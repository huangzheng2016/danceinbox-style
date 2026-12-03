package run

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"MODULE_NAME/biz/dal/db/model"
)

const (
	textFlushBytes    = 4096
	textFlushInterval = 250 * time.Millisecond
	maxRunErrorBytes  = 900
	maxEventDataBytes = 16 << 10
)

// Agent produces a run's output. Replace DemoAgent with the project's model
// call: stream tokens through Text, wrap each tool invocation in Tool.
type Agent interface {
	Run(ctx context.Context, ex *model.Example, out Output) error
}

type Output interface {
	// Think appends a chunk of reasoning / intermediate thought.
	Think(delta string)
	// Text appends a chunk of the Markdown answer.
	Text(delta string)
	// Tool records a tool call, runs fn, and records its result or error.
	Tool(ctx context.Context, name string, args any, fn func(context.Context) (any, error)) (any, error)
}

type emitter struct {
	s     *Service
	runID int64

	mu        sync.Mutex
	seq       int64
	tools     int
	textBuf   strings.Builder
	textSince time.Time
}

func (e *emitter) Think(delta string) {
	e.emit("think", map[string]string{"delta": delta})
}

func (e *emitter) Text(delta string) {
	if delta == "" {
		return
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.textBuf.Len() == 0 {
		e.textSince = time.Now()
	}
	e.textBuf.WriteString(delta)
	if e.textBuf.Len() >= textFlushBytes || time.Since(e.textSince) >= textFlushInterval {
		e.flushTextLocked()
	}
}

func (e *emitter) Tool(ctx context.Context, name string, args any, fn func(context.Context) (any, error)) (any, error) {
	e.mu.Lock()
	e.tools++
	id := fmt.Sprintf("t%d", e.tools)
	e.mu.Unlock()
	e.emit("tool_call", map[string]any{"id": id, "name": name, "args": capValue(args, maxEventDataBytes-512)})
	start := time.Now()
	out, err := fn(ctx)
	result := map[string]any{"id": id, "duration_ms": time.Since(start).Milliseconds()}
	if err != nil {
		result["error"] = truncateUTF8(err.Error(), maxRunErrorBytes)
	} else {
		result["output"] = capValue(out, maxEventDataBytes-512)
	}
	e.emit("tool_result", result)
	return out, err
}

func (e *emitter) status(status, msg string) {
	e.mu.Lock()
	e.flushTextLocked()
	e.mu.Unlock()
	msg = truncateUTF8(msg, maxRunErrorBytes)
	r := e.s.q.Run
	_, err := r.WithContext(context.Background()).Where(r.ID.Eq(e.runID)).UpdateSimple(r.Status.Value(status), r.Error.Value(msg), r.EndedAt.Value(endedAt(status)))
	if err != nil {
		log.Printf("run %d: update status: %v", e.runID, err)
	}
	e.emit("status", map[string]string{"status": status, "error": msg})
}

func endedAt(status string) int64 {
	if status == model.RunRunning || status == model.RunQueued {
		return 0
	}
	return time.Now().Unix()
}

// emit flushes any buffered text, stores the event, then pushes it to live
// subscribers. Storage uses a detached context: a canceled run still records
// how it ended.
func (e *emitter) emit(typ string, data any) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.flushTextLocked()
	e.emitLocked(typ, data)
}

func (e *emitter) flushTextLocked() {
	if e.textBuf.Len() == 0 {
		return
	}
	delta := e.textBuf.String()
	e.textBuf.Reset()
	e.textSince = time.Time{}
	e.emitLocked("text", map[string]string{"delta": delta})
}

func (e *emitter) emitLocked(typ string, data any) {
	raw := encodeEvent(e.runID, typ, data)
	e.seq++
	ev := &model.RunEvent{RunID: e.runID, Seq: e.seq, Type: typ, Data: string(raw)}
	if err := e.s.q.RunEvent.WithContext(context.Background()).Create(ev); err != nil {
		log.Printf("run %d: store event %d: %v", e.runID, e.seq, err)
	}
	e.s.publish(e.runID, Event{Seq: e.seq, Type: typ, Data: raw})
}

func encodeEvent(runID int64, typ string, data any) json.RawMessage {
	raw, err := json.Marshal(data)
	if err != nil {
		log.Printf("run %d: marshal %s: %v", runID, typ, err)
		fallback, _ := json.Marshal(map[string]string{"error": truncateUTF8(err.Error(), maxRunErrorBytes)})
		return fallback
	}
	if len(raw) <= maxEventDataBytes {
		return raw
	}
	// Halve the preview budget so JSON escaping still fits under maxEventDataBytes.
	trimmed, _ := json.Marshal(map[string]any{"truncated": true, "preview": truncateUTF8(string(raw), maxEventDataBytes/2)})
	return trimmed
}

func capValue(v any, max int) any {
	if v == nil {
		return nil
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return map[string]string{"error": truncateUTF8(err.Error(), maxRunErrorBytes)}
	}
	if len(raw) <= max {
		return json.RawMessage(raw)
	}
	return map[string]any{"truncated": true, "preview": truncateUTF8(string(raw), max/2)}
}

func truncateUTF8(s string, max int) string {
	if max <= 0 {
		return ""
	}
	s = strings.ToValidUTF8(s, "")
	if len(s) <= max {
		return s
	}
	for max > 0 && !utf8.RuneStart(s[max]) {
		max--
	}
	return s[:max]
}
