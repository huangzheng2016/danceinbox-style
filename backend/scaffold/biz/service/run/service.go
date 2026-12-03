// Package run executes agents in the background and streams their output.
//
// Every event a run emits is stored with a per-run sequence number before it is
// pushed to live subscribers. Clients replay from the store and then follow the
// live feed, so a dropped connection resumes with Last-Event-ID and nothing is
// lost or duplicated. The event types are the contract with the frontend's
// useAgentStream: status, text, tool_call, tool_result, done.
package run

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"MODULE_NAME/biz/dal/db"
	"MODULE_NAME/biz/dal/db/model"
	"MODULE_NAME/biz/dal/db/query"
	"MODULE_NAME/biz/errs"
	"MODULE_NAME/biz/extension/cache"
	"MODULE_NAME/biz/service/settings"

	"gorm.io/gorm"
)

// runs across the whole process; more would starve the agent backend
const maxConcurrent = 4

type Event struct {
	Seq  int64
	Type string
	Data json.RawMessage
}

type Service struct {
	q        *query.Query
	cache    cache.Cache
	agent    Agent
	settings *settings.Service
	slots    chan struct{}

	mu      sync.Mutex
	subs    map[int64]map[chan Event]struct{}
	cancels map[int64]context.CancelFunc
}

func NewService(q *query.Query, c cache.Cache, agent Agent, st *settings.Service) *Service {
	return &Service{
		q: q, cache: c, agent: agent, settings: st,
		slots:   make(chan struct{}, maxConcurrent),
		subs:    map[int64]map[chan Event]struct{}{},
		cancels: map[int64]context.CancelFunc{},
	}
}

// RecoverOrphanRuns marks runs left queued or running by a previous process as
// failed. Called from serve(), not NewService(), so CLI commands like adduser
// do not kill runs in a live server.
func (s *Service) RecoverOrphanRuns(ctx context.Context) error {
	r := s.q.Run
	_, err := r.WithContext(ctx).
		Where(r.Status.In(model.RunQueued, model.RunRunning)).
		UpdateSimple(r.Status.Value(model.RunFailed), r.Error.Value("服务重启，运行中断"), r.EndedAt.Value(time.Now().Unix()))
	return err
}

// Start begins a run of the example and returns immediately; output arrives as events.
func (s *Service) Start(ctx context.Context, exampleID, userID int64) (*model.Run, error) {
	e := s.q.Example
	ex, err := e.WithContext(ctx).Where(e.ID.Eq(exampleID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errs.NotFound("示例不存在")
	}
	if err != nil {
		return nil, err
	}
	if ex.Status != model.StatusEnabled {
		return nil, errs.Conflict("示例已停用，不能运行")
	}
	// read per run, so a change in 系统设置 applies to the next run without a restart
	cfg, err := s.settings.Current(ctx)
	if err != nil {
		return nil, err
	}
	if cfg.Settings.RunsPaused {
		return nil, errs.Conflict("管理员已暂停新的运行")
	}

	// The check for an active run and the insert must not interleave between requests.
	unlock, ok, err := s.cache.TryLock(ctx, fmt.Sprintf("run:start:%d", exampleID), 10*time.Second)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, errs.Conflict("正在启动，请稍候")
	}
	defer unlock()

	r := s.q.Run
	active, err := r.WithContext(ctx).Where(r.ExampleID.Eq(exampleID), r.Status.In(model.RunQueued, model.RunRunning)).Count()
	if err != nil {
		return nil, err
	}
	if active > 0 {
		return nil, errs.Conflict("该示例已有运行中的任务")
	}
	select {
	case s.slots <- struct{}{}:
	default:
		return nil, errs.Conflict("运行中的任务过多，请稍后再试")
	}

	run := &model.Run{ExampleID: exampleID, Status: model.RunQueued, CreatedBy: userID}
	if err := r.WithContext(ctx).Create(run); err != nil {
		<-s.slots
		return nil, err
	}
	runCtx, cancel := context.WithTimeout(context.Background(), time.Duration(cfg.Settings.RunTimeoutSeconds)*time.Second)
	s.mu.Lock()
	s.cancels[run.ID] = cancel
	s.mu.Unlock()
	go s.execute(runCtx, run.ID, ex)
	return run, nil
}

func (s *Service) execute(ctx context.Context, runID int64, ex *model.Example) {
	em := &emitter{s: s, runID: runID}
	defer func() {
		if r := recover(); r != nil {
			log.Printf("run %d: panic: %v", runID, r)
			em.status(model.RunFailed, fmt.Sprintf("内部异常: %v", r))
			em.emit("done", map[string]string{"status": model.RunFailed})
		}
		<-s.slots
		s.mu.Lock()
		if cancel, ok := s.cancels[runID]; ok {
			cancel()
			delete(s.cancels, runID)
		}
		s.mu.Unlock()
	}()
	em.status(model.RunRunning, "")

	err := s.agent.Run(ctx, ex, em)
	status, msg := model.RunSucceeded, ""
	switch {
	case errors.Is(ctx.Err(), context.Canceled):
		status, msg = model.RunCanceled, "已停止"
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		status, msg = model.RunFailed, "运行超时"
	case err != nil:
		status, msg = model.RunFailed, err.Error()
	}
	em.status(status, msg)
	em.emit("done", map[string]string{"status": status})
}

// CancelAll cancels every in-flight run, used on graceful shutdown.
func (s *Service) CancelAll() {
	s.mu.Lock()
	cancels := make([]context.CancelFunc, 0, len(s.cancels))
	for _, cancel := range s.cancels {
		cancels = append(cancels, cancel)
	}
	s.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
}

// Cancel stops a running run. Stopping a finished run is a no-op.
func (s *Service) Cancel(ctx context.Context, runID int64) error {
	if _, err := s.Get(ctx, runID); err != nil {
		return err
	}
	s.mu.Lock()
	cancel := s.cancels[runID]
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	return nil
}

func (s *Service) Get(ctx context.Context, runID int64) (*model.Run, error) {
	r := s.q.Run
	run, err := r.WithContext(ctx).Where(r.ID.Eq(runID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errs.NotFound("运行记录不存在")
	}
	return run, err
}

func (s *Service) List(ctx context.Context, exampleID int64, page, size int32) ([]*model.Run, int64, error) {
	r := s.q.Run
	offset, limit := db.Page(page, size)
	return r.WithContext(ctx).Where(r.ExampleID.Eq(exampleID)).Order(r.ID.Desc()).FindByPage(offset, limit)
}

// Subscribe returns the stored events after `after` and, unless the run has
// finished, a channel of the events that follow. Call stop when done.
func (s *Service) Subscribe(ctx context.Context, runID, after int64) (replay []Event, live <-chan Event, stop func(), err error) {
	run, err := s.Get(ctx, runID)
	if err != nil {
		return nil, nil, nil, err
	}
	// Register before reading the store: an event emitted in between is then in
	// both, and the caller drops it by sequence, instead of being in neither.
	ch := make(chan Event, 256)
	s.mu.Lock()
	if s.subs[runID] == nil {
		s.subs[runID] = map[chan Event]struct{}{}
	}
	s.subs[runID][ch] = struct{}{}
	s.mu.Unlock()
	stop = func() {
		s.mu.Lock()
		if _, ok := s.subs[runID][ch]; ok {
			delete(s.subs[runID], ch)
			close(ch)
		}
		s.mu.Unlock()
	}

	ev := s.q.RunEvent
	rows, err := ev.WithContext(ctx).Where(ev.RunID.Eq(runID), ev.Seq.Gt(after)).Order(ev.Seq).Find()
	if err != nil {
		stop()
		return nil, nil, nil, err
	}
	replay = toEvents(rows)
	if n := len(replay); n > 0 && replay[n-1].Type == "done" {
		stop()
		return replay, nil, func() {}, nil
	}
	// Check after loading replay: if the run is no longer active in this process
	// (finished in the race window or left by a crashed process), unsubscribe so
	// the caller does not wait forever on ch.
	s.mu.Lock()
	_, active := s.cancels[runID]
	s.mu.Unlock()
	if !active || run.EndedAt != 0 {
		stop()
		if more, err := ev.WithContext(ctx).Where(ev.RunID.Eq(runID), ev.Seq.Gt(after)).Order(ev.Seq).Find(); err == nil {
			replay = toEvents(more)
		}
		if n := len(replay); n > 0 && replay[n-1].Type == "done" {
			return replay, nil, func() {}, nil
		}
		if latest, err := s.Get(ctx, runID); err == nil {
			run = latest
		}
		seq := after
		if n := len(replay); n > 0 {
			seq = replay[n-1].Seq
		}
		data, _ := json.Marshal(map[string]string{"status": run.Status})
		return append(replay, Event{Seq: seq + 1, Type: "done", Data: data}), nil, func() {}, nil
	}
	return replay, ch, stop, nil
}

// PruneExpired deletes RunEvent rows for terminal runs older than retention in
// bounded batches. Run summary rows are kept.
func (s *Service) PruneExpired(ctx context.Context, retention time.Duration, batchSize, maxBatches int) (int64, error) {
	if retention <= 0 {
		return 0, nil
	}
	if batchSize <= 0 {
		batchSize = 500
	}
	if maxBatches <= 0 {
		maxBatches = 20
	}
	unlock, ok, err := s.cache.TryLock(ctx, "run:prune", time.Minute)
	if err != nil || !ok {
		return 0, err
	}
	defer unlock()

	cutoff := time.Now().Add(-retention).Unix()
	r, ev := s.q.Run, s.q.RunEvent
	var deleted int64
	for range maxBatches {
		rows, err := ev.WithContext(ctx).
			Select(ev.ID).
			Join(r, ev.RunID.EqCol(r.ID)).
			Where(r.EndedAt.Gt(0), r.EndedAt.Lt(cutoff)).
			Limit(batchSize).
			Find()
		if err != nil {
			return deleted, err
		}
		if len(rows) == 0 {
			break
		}
		ids := make([]int64, len(rows))
		for i, row := range rows {
			ids[i] = row.ID
		}
		res, err := ev.WithContext(ctx).Where(ev.ID.In(ids...)).Delete()
		if err != nil {
			return deleted, err
		}
		deleted += res.RowsAffected
		if len(rows) < batchSize {
			break
		}
	}
	return deleted, nil
}

func toEvents(rows []*model.RunEvent) []Event {
	out := make([]Event, len(rows))
	for i, r := range rows {
		out[i] = Event{Seq: r.Seq, Type: r.Type, Data: json.RawMessage(r.Data)}
	}
	return out
}

func (s *Service) publish(runID int64, e Event) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for ch := range s.subs[runID] {
		select {
		case ch <- e:
		default:
			// A subscriber this far behind is dropped; it reconnects and replays from the store.
			delete(s.subs[runID], ch)
			close(ch)
		}
	}
	if e.Type == "done" {
		for ch := range s.subs[runID] {
			close(ch)
		}
		delete(s.subs, runID)
	}
}
