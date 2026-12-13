// Package gm is the messaging engine inside Orbit Messages.
//
// It links to Google Messages on the phone the same way Google Messages for Web
// does, using libgm from mautrix-gmessages (AGPL-3.0), and hands the app plain
// JSON. Everything goes through Google Messages: it must stay installed, set as
// the default texting app, and online.
package gm

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/rs/zerolog"
	"go.mau.fi/util/exhttp"
	"google.golang.org/protobuf/proto"

	"go.mau.fi/mautrix-gmessages/pkg/libgm"
	"go.mau.fi/mautrix-gmessages/pkg/libgm/events"
	"go.mau.fi/mautrix-gmessages/pkg/libgm/gmproto"
	"go.mau.fi/mautrix-gmessages/pkg/libgm/util"
)

// Listener gets every live update as a kind and a JSON string.
// Kinds: state, conv, msg, typing, pair_emoji, pair_done, pair_failed.
type Listener interface {
	OnEvent(kind string, data string)
}

// Engine is one link to Google Messages.
type Engine struct {
	dir     string
	l       Listener
	log     zerolog.Logger
	logFile *os.File

	mu         sync.Mutex
	cli        *libgm.Client
	pairCli    *libgm.Client
	pairCancel context.CancelFunc
	// The last sign-in, kept in memory only, so a failed pairing can be retried without signing in again.
	lastCookies string

	metaMu  sync.Mutex
	sims    map[string]*gmproto.SIMCard
	selfIDs map[string]bool
	convs   map[string]*gmproto.Conversation

	stateMu sync.Mutex
	state   string
	detail  string
	email   string
}

type savedMeta struct {
	SIMs    []json.RawMessage `json:"sims"`
	SelfIDs []string          `json:"self_ids"`
	Email   string            `json:"email"`
}

// NewEngine makes an engine that keeps its files in dataDir.
func NewEngine(dataDir string, l Listener) *Engine {
	_ = os.MkdirAll(dataDir, 0o700)
	e := &Engine{
		dir:     dataDir,
		l:       l,
		sims:    map[string]*gmproto.SIMCard{},
		selfIDs: map[string]bool{"1": true},
		convs:   map[string]*gmproto.Conversation{},
		state:   "starting",
	}
	logPath := filepath.Join(dataDir, "engine.log")
	if st, err := os.Stat(logPath); err == nil && st.Size() > 2<<20 {
		_ = os.Rename(logPath, logPath+".1")
	}
	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err == nil {
		e.logFile = f
		e.log = zerolog.New(f).With().Timestamp().Logger().Level(zerolog.InfoLevel)
	} else {
		e.log = zerolog.Nop()
	}
	e.loadMeta()
	if !e.HasSession() {
		e.state = "unlinked"
	}
	return e
}

// ---------- small helpers ----------

func (e *Engine) emit(kind string, v any) {
	if e.l == nil {
		return
	}
	data, err := json.Marshal(v)
	if err != nil {
		return
	}
	defer func() {
		if r := recover(); r != nil {
			e.log.Error().Any("panic", r).Str("kind", kind).Msg("Listener panicked")
		}
	}()
	e.l.OnEvent(kind, string(data))
}

func (e *Engine) setState(state, detail string) {
	e.stateMu.Lock()
	changed := e.state != state || e.detail != detail
	e.state, e.detail = state, detail
	email := e.email
	e.stateMu.Unlock()
	if changed {
		e.log.Info().Str("state", state).Str("detail", detail).Msg("State")
		e.emit("state", map[string]string{"state": state, "detail": detail, "email": email})
	}
}

// State returns {"state","detail","email","linked"} as JSON.
// States: unlinked, starting, connecting, connected, other_session, phone_offline, error, logged_out.
func (e *Engine) State() string {
	e.stateMu.Lock()
	defer e.stateMu.Unlock()
	data, _ := json.Marshal(map[string]any{"state": e.state, "detail": e.detail, "email": e.email, "linked": e.HasSession()})
	return string(data)
}

func (e *Engine) client() (*libgm.Client, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.cli == nil {
		return nil, errors.New("not linked to Google Messages")
	}
	return e.cli, nil
}

func ctxTimeout(d time.Duration) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), d)
}

func (e *Engine) addSelfID(id string) {
	if id == "" {
		return
	}
	e.metaMu.Lock()
	e.selfIDs[id] = true
	e.metaMu.Unlock()
}

func (e *Engine) isSelfID(id string) bool {
	e.metaMu.Lock()
	defer e.metaMu.Unlock()
	return e.selfIDs[id]
}

func (e *Engine) senderName(convID, participantID string) string {
	e.metaMu.Lock()
	c := e.convs[convID]
	e.metaMu.Unlock()
	if c == nil {
		return ""
	}
	for _, p := range c.GetParticipants() {
		if p.GetID().GetParticipantID() == participantID {
			return e.personName(p)
		}
	}
	return ""
}

func (e *Engine) rememberConv(c *gmproto.Conversation) {
	if c == nil || c.GetConversationID() == "" {
		return
	}
	e.metaMu.Lock()
	e.convs[c.GetConversationID()] = c
	e.metaMu.Unlock()
}

func (e *Engine) simFor(convID string) *gmproto.SIMPayload {
	e.metaMu.Lock()
	defer e.metaMu.Unlock()
	c := e.convs[convID]
	if c != nil {
		if sim, ok := e.sims[c.GetDefaultOutgoingID()]; ok {
			return sim.GetSIMData().GetSIMPayload()
		}
		if p := c.GetSimCard().GetSIMData().GetSIMPayload(); p != nil {
			return p
		}
	}
	for _, sim := range e.sims {
		return sim.GetSIMData().GetSIMPayload()
	}
	return nil
}

// ---------- saved files ----------

func (e *Engine) sessionPath() string { return filepath.Join(e.dir, "session.json") }
func (e *Engine) metaPath() string    { return filepath.Join(e.dir, "meta.json") }

func writeAtomic(path string, data []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (e *Engine) loadSession() (*libgm.AuthData, error) {
	data, err := os.ReadFile(e.sessionPath())
	if err != nil {
		return nil, err
	}
	ad := libgm.NewAuthData()
	if err := json.Unmarshal(data, ad); err != nil {
		return nil, err
	}
	if ad.TachyonAuthToken == nil {
		return nil, errors.New("saved link is incomplete")
	}
	return ad, nil
}

func (e *Engine) saveSession(ad *libgm.AuthData) {
	if ad == nil {
		return
	}
	data, err := json.Marshal(ad)
	if err != nil {
		e.log.Err(err).Msg("Failed to encode session")
		return
	}
	if err := writeAtomic(e.sessionPath(), data); err != nil {
		e.log.Err(err).Msg("Failed to save session")
	}
}

func (e *Engine) loadMeta() {
	data, err := os.ReadFile(e.metaPath())
	if err != nil {
		return
	}
	var m savedMeta
	if json.Unmarshal(data, &m) != nil {
		return
	}
	e.metaMu.Lock()
	for _, raw := range m.SIMs {
		var sim gmproto.SIMCard
		if protoJSONUnmarshal(raw, &sim) == nil {
			e.sims[sim.GetSIMParticipant().GetID()] = &sim
		}
	}
	for _, id := range m.SelfIDs {
		e.selfIDs[id] = true
	}
	e.metaMu.Unlock()
	e.email = m.Email
}

func (e *Engine) saveMeta() {
	e.metaMu.Lock()
	m := savedMeta{}
	for _, sim := range e.sims {
		if raw, err := protoJSONMarshal(sim); err == nil {
			m.SIMs = append(m.SIMs, raw)
		}
	}
	for id := range e.selfIDs {
		m.SelfIDs = append(m.SelfIDs, id)
	}
	e.metaMu.Unlock()
	e.stateMu.Lock()
	m.Email = e.email
	e.stateMu.Unlock()
	if data, err := json.Marshal(m); err == nil {
		_ = writeAtomic(e.metaPath(), data)
	}
}

// HasSession says whether this phone has a saved link.
func (e *Engine) HasSession() bool {
	_, err := e.loadSession()
	return err == nil
}

func browserDetails() *gmproto.BrowserDetails {
	return &gmproto.BrowserDetails{
		UserAgent:   util.UserAgent,
		BrowserType: gmproto.BrowserType_OTHER,
		OS:          "Orbit Messages",
		DeviceType:  gmproto.DeviceType_TABLET,
	}
}

// ---------- linking ----------

// StartLink signs in with Google account cookies and asks the phone to pair.
// cookiesJSON is {"SID":"…","SAPISID":"…",…}. The pairing emoji arrives as a
// pair_emoji event; then pair_done or pair_failed.
func (e *Engine) StartLink(cookiesJSON string) error {
	e.mu.Lock()
	e.lastCookies = cookiesJSON
	e.mu.Unlock()
	var cookies map[string]string
	if err := json.Unmarshal([]byte(cookiesJSON), &cookies); err != nil {
		return fmt.Errorf("couldn't read the sign-in cookies: %w", err)
	}
	for _, need := range []string{"SID", "HSID", "SSID", "APISID", "SAPISID", "OSID"} {
		if cookies[need] == "" {
			return fmt.Errorf("sign-in isn't finished yet (missing %s)", need)
		}
	}
	e.CancelLink()
	ad := libgm.NewAuthData()
	ad.Cookies = cookies
	cli := libgm.NewClient(ad, nil, e.log.With().Str("component", "libgm-pair").Logger(), exhttp.SensibleClientSettings)
	cli.BrowserDetails = browserDetails()
	cli.SetEventHandler(func(evt any) {
		e.log.Debug().Type("event_type", evt).Msg("Event while pairing")
	})
	bgCtx, cancel := context.WithCancel(context.Background())
	e.mu.Lock()
	e.pairCli = cli
	e.pairCancel = cancel
	e.mu.Unlock()
	go e.runLink(cli, bgCtx)
	return nil
}

func (e *Engine) runLink(cli *libgm.Client, bgCtx context.Context) {
	fail := func(reason string, err error) {
		e.log.Err(err).Str("reason", reason).Msg("Linking failed")
		cli.Disconnect()
		e.mu.Lock()
		if e.pairCli == cli {
			e.pairCli = nil
		}
		e.mu.Unlock()
		e.emit("pair_failed", map[string]string{"reason": reason, "error": errString(err)})
	}
	ctx, cancel := context.WithTimeout(bgCtx, 2*time.Minute)
	defer cancel()
	if err := cli.FetchConfig(ctx); err != nil {
		fail("config", err)
		return
	}
	email := cli.Config.GetDeviceInfo().GetEmail()
	emoji, sess, err := cli.StartGaiaPairing(ctx, bgCtx)
	if err != nil {
		reason := "start"
		switch {
		case errors.Is(err, libgm.ErrNoDevicesFound):
			reason = "no_devices"
		case errors.Is(err, libgm.ErrPhoneNotFound):
			reason = "phone_not_found"
		case errors.Is(err, libgm.ErrPhoneInactive):
			reason = "phone_inactive"
		case errors.Is(err, libgm.ErrPairingInitTimeout):
			reason = "phone_not_responding"
		case errors.Is(err, events.ErrAttestationRequired):
			reason = "attestation"
		}
		fail(reason, err)
		return
	}
	e.emit("pair_emoji", map[string]string{"emoji": emoji, "email": email})
	waitCtx, waitCancel := context.WithTimeout(bgCtx, 5*time.Minute)
	defer waitCancel()
	_, err = cli.FinishGaiaPairing(waitCtx, sess)
	if err != nil {
		reason := "wait"
		switch {
		case errors.Is(err, libgm.ErrIncorrectEmoji):
			reason = "wrong_emoji"
		case errors.Is(err, libgm.ErrPairingCancelled):
			reason = "cancelled"
		case errors.Is(err, libgm.ErrPairingTimeout), errors.Is(err, context.DeadlineExceeded):
			reason = "timeout"
		case errors.Is(err, context.Canceled):
			reason = "cancelled"
		}
		fail(reason, err)
		return
	}
	e.stateMu.Lock()
	e.email = email
	e.stateMu.Unlock()
	e.saveSession(cli.AuthData)
	e.saveMeta()
	cli.Disconnect()
	e.mu.Lock()
	if e.pairCli == cli {
		e.pairCli = nil
		e.pairCancel = nil
	}
	e.mu.Unlock()
	e.mu.Lock()
	e.lastCookies = ""
	e.mu.Unlock()
	e.emit("pair_done", map[string]string{"email": email})
	go func() {
		if err := e.Start(); err != nil {
			e.log.Err(err).Msg("Failed to connect after linking")
		}
	}()
}

// CanRetryLink says whether there's a sign-in from this session to retry pairing with.
func (e *Engine) CanRetryLink() bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.lastCookies != ""
}

// RetryLink asks the phone to pair again using the last sign-in, without signing in again.
func (e *Engine) RetryLink() error {
	e.mu.Lock()
	c := e.lastCookies
	e.mu.Unlock()
	if c == "" {
		return errors.New("sign in again first")
	}
	return e.StartLink(c)
}

// CancelLink stops a sign-in that is waiting on the phone.
func (e *Engine) CancelLink() {
	e.mu.Lock()
	cli, cancel := e.pairCli, e.pairCancel
	e.pairCli, e.pairCancel = nil, nil
	e.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	if cli != nil {
		cli.Disconnect()
	}
}

// Unlink removes this device from Google Messages and forgets the saved link.
func (e *Engine) Unlink() error {
	e.mu.Lock()
	cli := e.cli
	e.cli = nil
	e.mu.Unlock()
	var err error
	if cli != nil {
		ctx, cancel := ctxTimeout(20 * time.Second)
		err = cli.Unpair(ctx)
		cancel()
		cli.Disconnect()
	}
	e.forget()
	e.setState("unlinked", "")
	return err
}

func (e *Engine) forget() {
	_ = os.Remove(e.sessionPath())
	_ = os.Remove(e.metaPath())
	e.metaMu.Lock()
	e.sims = map[string]*gmproto.SIMCard{}
	e.selfIDs = map[string]bool{"1": true}
	e.convs = map[string]*gmproto.Conversation{}
	e.metaMu.Unlock()
}

// ---------- connection ----------

// Start connects using the saved link. It's safe to call again.
func (e *Engine) Start() error {
	e.mu.Lock()
	if e.cli != nil {
		e.mu.Unlock()
		return nil
	}
	ad, err := e.loadSession()
	if err != nil {
		e.mu.Unlock()
		e.setState("unlinked", "")
		return errors.New("not linked to Google Messages yet")
	}
	cli := libgm.NewClient(ad, nil, e.log.With().Str("component", "libgm").Logger(), exhttp.SensibleClientSettings)
	cli.BrowserDetails = browserDetails()
	cli.SetEventHandler(e.handle)
	e.cli = cli
	e.mu.Unlock()

	e.setState("connecting", "")
	ctx, cancel := ctxTimeout(45 * time.Second)
	defer cancel()
	if err := cli.FetchConfig(ctx); err != nil {
		e.log.Warn().Err(err).Msg("Couldn't fetch config")
	} else if email := cli.Config.GetDeviceInfo().GetEmail(); email != "" {
		e.stateMu.Lock()
		e.email = email
		e.stateMu.Unlock()
	}
	if err := cli.Connect(context.Background()); err != nil {
		e.mu.Lock()
		if e.cli == cli {
			e.cli = nil
		}
		e.mu.Unlock()
		cli.Disconnect()
		if isLoggedOutErr(err) {
			e.forget()
			e.setState("logged_out", errString(err))
		} else {
			e.setState("error", errString(err))
		}
		return err
	}
	e.saveSession(cli.AuthData)
	e.setState("connected", "")
	return nil
}

func isLoggedOutErr(err error) bool {
	if err == nil {
		return false
	}
	s := strings.ToLower(err.Error())
	return strings.Contains(s, "401") || strings.Contains(s, "unauthenticated") ||
		strings.Contains(s, "not logged in") || errors.Is(err, events.ErrRequestedEntityNotFound) ||
		errors.Is(err, events.ErrInvalidCredentials)
}

// Stop disconnects but keeps the saved link.
func (e *Engine) Stop() {
	e.mu.Lock()
	cli := e.cli
	e.cli = nil
	e.mu.Unlock()
	if cli != nil {
		e.saveSession(cli.AuthData)
		cli.Disconnect()
	}
	e.saveMeta()
	if e.HasSession() {
		e.setState("stopped", "")
	}
}

// Reconnect drops the connection and connects again.
func (e *Engine) Reconnect() error {
	e.Stop()
	return e.Start()
}

// UseHere makes this app the active Google Messages web session
// (for when Messages for Web was opened somewhere else).
func (e *Engine) UseHere() error {
	cli, err := e.client()
	if err != nil {
		return err
	}
	ctx, cancel := ctxTimeout(20 * time.Second)
	defer cancel()
	return cli.SetActiveSession(ctx)
}

func (e *Engine) handle(evt any) {
	switch v := evt.(type) {
	case *gmproto.Conversation:
		e.rememberConv(v)
		e.emit("conv", e.convToJS(v))
	case *libgm.WrappedMessage:
		if v.Message == nil {
			return
		}
		e.emit("msg", e.msgToJS(v.Message, v.IsOld))
	case *gmproto.TypingData:
		e.emit("typing", map[string]any{
			"conv":   v.GetConversationID(),
			"on":     v.GetType() == gmproto.TypingTypes_STARTED_TYPING,
			"number": v.GetUser().GetNumber(),
		})
	case *gmproto.Settings:
		e.metaMu.Lock()
		for _, sim := range v.GetSIMCards() {
			id := sim.GetSIMParticipant().GetID()
			e.sims[id] = sim
			if id != "" {
				e.selfIDs[id] = true
			}
		}
		e.metaMu.Unlock()
		e.saveMeta()
	case *gmproto.UserAlertEvent:
		switch v.GetAlertType() {
		case gmproto.AlertType_BROWSER_ACTIVE:
			e.setState("connected", "")
			e.emit("resync", map[string]string{})
		case gmproto.AlertType_BROWSER_INACTIVE:
			e.setState("other_session", "")
		case gmproto.AlertType_BROWSER_INACTIVE_FROM_TIMEOUT, gmproto.AlertType_BROWSER_INACTIVE_FROM_INACTIVITY:
			e.setState("other_session", "timeout")
		case gmproto.AlertType_MOBILE_BATTERY_LOW:
			e.emit("phone", map[string]string{"battery": "low"})
		case gmproto.AlertType_MOBILE_BATTERY_RESTORED:
			e.emit("phone", map[string]string{"battery": "ok"})
		}
	case *events.PhoneNotResponding:
		e.setState("phone_offline", "")
	case *events.PhoneRespondingAgain, *events.ListenRecovered:
		e.setState("connected", "")
	case *events.ListenTemporaryError:
		e.setState("connecting", errString(v.Error))
	case *events.ListenFatalError:
		if isLoggedOutErr(v.Error) {
			e.loggedOut(errString(v.Error))
		} else {
			e.setState("error", errString(v.Error))
		}
	case *events.GaiaLoggedOut:
		e.loggedOut("Signed out of Google")
	case *gmproto.RevokePairData:
		e.loggedOut("Unlinked from Google Messages")
	case *events.AuthTokenRefreshed:
		if cli, err := e.client(); err == nil {
			e.saveSession(cli.AuthData)
		}
	case *events.NoDataReceived:
		e.emit("resync", map[string]string{})
	}
}

func (e *Engine) loggedOut(detail string) {
	e.mu.Lock()
	cli := e.cli
	e.cli = nil
	e.mu.Unlock()
	if cli != nil {
		go cli.Disconnect()
	}
	e.forget()
	e.setState("logged_out", detail)
}

func errString(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// ---------- chats and messages ----------

type jsCursor struct {
	ID string `json:"id"`
	TS int64  `json:"ts"`
}

func parseCursor(s string) *gmproto.Cursor {
	if s == "" {
		return nil
	}
	var c jsCursor
	if json.Unmarshal([]byte(s), &c) != nil || (c.ID == "" && c.TS == 0) {
		return nil
	}
	return &gmproto.Cursor{LastItemID: c.ID, LastItemTimestamp: c.TS}
}

func cursorJS(c *gmproto.Cursor) *jsCursor {
	if c == nil || (c.GetLastItemID() == "" && c.GetLastItemTimestamp() == 0) {
		return nil
	}
	return &jsCursor{ID: c.GetLastItemID(), TS: c.GetLastItemTimestamp()}
}

// Conversations lists chats. folder is "inbox" or "archive". cursor is "" or a
// cursor JSON from an earlier call. Returns {"convs":[…],"cursor":…}.
func (e *Engine) Conversations(folder string, count int, cursor string) (string, error) {
	cli, err := e.client()
	if err != nil {
		return "", err
	}
	req := &gmproto.ListConversationsRequest{Count: int64(count), Folder: gmproto.ListConversationsRequest_INBOX}
	if folder == "archive" {
		req.Folder = gmproto.ListConversationsRequest_ARCHIVE
	}
	if c := parseCursor(cursor); c != nil {
		req.Cursor = c
	}
	ctx, cancel := ctxTimeout(40 * time.Second)
	defer cancel()
	resp, err := cli.ListConversations(ctx, req)
	if err != nil {
		return "", err
	}
	out := struct {
		Convs  []jsConv  `json:"convs"`
		Cursor *jsCursor `json:"cursor"`
	}{Convs: []jsConv{}}
	for _, c := range resp.GetConversations() {
		e.rememberConv(c)
		out.Convs = append(out.Convs, e.convToJS(c))
	}
	out.Cursor = cursorJS(resp.GetCursor())
	data, _ := json.Marshal(out)
	return string(data), nil
}

// Conversation returns one chat as JSON.
func (e *Engine) Conversation(convID string) (string, error) {
	cli, err := e.client()
	if err != nil {
		return "", err
	}
	ctx, cancel := ctxTimeout(30 * time.Second)
	defer cancel()
	c, err := cli.GetConversation(ctx, convID)
	if err != nil {
		return "", err
	}
	e.rememberConv(c)
	data, _ := json.Marshal(e.convToJS(c))
	return string(data), nil
}

// Messages returns {"msgs":[oldest…newest],"cursor":…,"total":n}.
func (e *Engine) Messages(convID string, count int, cursor string) (string, error) {
	cli, err := e.client()
	if err != nil {
		return "", err
	}
	ctx, cancel := ctxTimeout(40 * time.Second)
	defer cancel()
	resp, err := cli.FetchMessages(ctx, convID, int64(count), parseCursor(cursor))
	if err != nil {
		return "", err
	}
	msgs := resp.GetMessages()
	out := struct {
		Msgs   []jsMsg   `json:"msgs"`
		Cursor *jsCursor `json:"cursor"`
		Total  int64     `json:"total"`
	}{Msgs: []jsMsg{}, Total: resp.GetTotalMessages()}
	for i := len(msgs) - 1; i >= 0; i-- {
		out.Msgs = append(out.Msgs, e.msgToJS(msgs[i], true))
	}
	out.Cursor = cursorJS(resp.GetCursor())
	if out.Cursor == nil && len(msgs) > 0 && len(msgs) >= count {
		oldest := msgs[len(msgs)-1]
		out.Cursor = &jsCursor{ID: oldest.GetMessageID(), TS: oldest.GetTimestamp() / 1000}
	}
	data, _ := json.Marshal(out)
	return string(data), nil
}

// Send sends a text. replyTo may be "". Returns the temporary ID that the
// message's live updates will carry until it gets its real ID.
func (e *Engine) Send(convID, text, replyTo string) (string, error) {
	cli, err := e.client()
	if err != nil {
		return "", err
	}
	tmp := util.GenerateTmpID()
	req := e.baseSend(convID, tmp, replyTo)
	req.MessagePayload.MessageInfo = []*gmproto.MessageInfo{{
		Data: &gmproto.MessageInfo_MessageContent{MessageContent: &gmproto.MessageContent{Content: text}},
	}}
	return tmp, e.doSend(cli, req)
}

// SendMedia sends a photo, video, audio or file, with optional text.
func (e *Engine) SendMedia(convID string, data []byte, fileName, mime, caption, replyTo string) (string, error) {
	cli, err := e.client()
	if err != nil {
		return "", err
	}
	ctx, cancel := ctxTimeout(3 * time.Minute)
	defer cancel()
	media, err := cli.UploadMedia(ctx, data, fileName, mime)
	if err != nil {
		return "", fmt.Errorf("upload failed: %w", err)
	}
	tmp := util.GenerateTmpID()
	req := e.baseSend(convID, tmp, replyTo)
	req.MessagePayload.MessageInfo = []*gmproto.MessageInfo{{
		Data: &gmproto.MessageInfo_MediaContent{MediaContent: media},
	}}
	if caption != "" {
		req.MessagePayload.MessageInfo = append(req.MessagePayload.MessageInfo, &gmproto.MessageInfo{
			Data: &gmproto.MessageInfo_MessageContent{MessageContent: &gmproto.MessageContent{Content: caption}},
		})
	}
	return tmp, e.doSend(cli, req)
}

func (e *Engine) baseSend(convID, tmp, replyTo string) *gmproto.SendMessageRequest {
	e.metaMu.Lock()
	c := e.convs[convID]
	e.metaMu.Unlock()
	outgoing := ""
	forceRCS := false
	if c != nil {
		outgoing = c.GetDefaultOutgoingID()
		forceRCS = c.GetType() == gmproto.ConversationType_RCS && c.GetSendMode() == gmproto.ConversationSendMode_SEND_MODE_AUTO
	}
	req := &gmproto.SendMessageRequest{
		ConversationID: convID,
		MessagePayload: &gmproto.MessagePayload{
			TmpID:          tmp,
			ConversationID: convID,
			ParticipantID:  outgoing,
			TmpID2:         tmp,
		},
		SIMPayload: e.simFor(convID),
		TmpID:      tmp,
		ForceRCS:   forceRCS,
	}
	if replyTo != "" {
		req.Reply = &gmproto.ReplyPayload{MessageID: replyTo}
	}
	return req
}

func (e *Engine) doSend(cli *libgm.Client, req *gmproto.SendMessageRequest) error {
	e.metaMu.Lock()
	_, known := e.convs[req.ConversationID]
	e.metaMu.Unlock()
	if !known {
		// Learn the chat's SIM and sending mode first.
		if c, err := e.Conversation(req.ConversationID); err == nil && c != "" {
			fresh := e.baseSend(req.ConversationID, req.TmpID, "")
			req.MessagePayload.ParticipantID = fresh.MessagePayload.ParticipantID
			req.SIMPayload = fresh.SIMPayload
			req.ForceRCS = fresh.ForceRCS
		}
	}
	ctx, cancel := ctxTimeout(60 * time.Second)
	defer cancel()
	resp, err := cli.SendMessage(ctx, req)
	if err != nil {
		return err
	}
	if resp.GetStatus() != gmproto.SendMessageResponse_SUCCESS {
		return fmt.Errorf("Google Messages didn't accept it (%s)", resp.GetStatus().String())
	}
	return nil
}

// React adds ("add"), swaps ("switch") or removes ("remove") a reaction.
func (e *Engine) React(convID, messageID, emoji, action string) error {
	cli, err := e.client()
	if err != nil {
		return err
	}
	act := gmproto.SendReactionRequest_ADD
	switch action {
	case "remove":
		act = gmproto.SendReactionRequest_REMOVE
	case "switch":
		act = gmproto.SendReactionRequest_SWITCH
	}
	ctx, cancel := ctxTimeout(30 * time.Second)
	defer cancel()
	resp, err := cli.SendReaction(ctx, &gmproto.SendReactionRequest{
		MessageID:    messageID,
		ReactionData: gmproto.MakeReactionData(emoji),
		Action:       act,
		SIMPayload:   e.simFor(convID),
	})
	if err != nil {
		return err
	}
	if !resp.GetSuccess() {
		return errors.New("Google Messages didn't accept the reaction")
	}
	return nil
}

// MarkRead marks a chat read up to a message.
func (e *Engine) MarkRead(convID, messageID string) error {
	cli, err := e.client()
	if err != nil {
		return err
	}
	ctx, cancel := ctxTimeout(20 * time.Second)
	defer cancel()
	return cli.MarkRead(ctx, convID, messageID)
}

// Typing tells the other person you're typing (RCS chats only).
func (e *Engine) Typing(convID string, on bool) error {
	cli, err := e.client()
	if err != nil {
		return err
	}
	ctx, cancel := ctxTimeout(15 * time.Second)
	defer cancel()
	return cli.SetTyping(ctx, convID, on, e.simFor(convID))
}

// DeleteMessage deletes a message on the phone.
func (e *Engine) DeleteMessage(messageID string) error {
	cli, err := e.client()
	if err != nil {
		return err
	}
	ctx, cancel := ctxTimeout(30 * time.Second)
	defer cancel()
	resp, err := cli.DeleteMessage(ctx, messageID)
	if err != nil {
		return err
	}
	if !resp.GetSuccess() {
		return errors.New("Google Messages didn't delete it")
	}
	return nil
}

// Media downloads and decrypts a photo or file. keyHex is the hex key from the message JSON.
func (e *Engine) Media(mediaID, keyHex string) ([]byte, error) {
	cli, err := e.client()
	if err != nil {
		return nil, err
	}
	key, err := hex.DecodeString(keyHex)
	if err != nil {
		return nil, err
	}
	path := filepath.Join(e.dir, "media", safeName(mediaID))
	if data, err := os.ReadFile(path); err == nil {
		return data, nil
	}
	ctx, cancel := ctxTimeout(2 * time.Minute)
	defer cancel()
	rc, err := cli.DownloadMedia(ctx, mediaID, key)
	if err != nil {
		return nil, err
	}
	defer rc.Close()
	data, err := io.ReadAll(rc)
	if err != nil {
		return nil, err
	}
	if len(data) < 8<<20 {
		_ = os.MkdirAll(filepath.Dir(path), 0o700)
		_ = os.WriteFile(path, data, 0o600)
	}
	return data, nil
}

func safeName(s string) string {
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	if b.Len() > 120 {
		return b.String()[:120]
	}
	return b.String()
}

// ClearMediaCache deletes downloaded photos and files.
func (e *Engine) ClearMediaCache() {
	_ = os.RemoveAll(filepath.Join(e.dir, "media"))
}

// Contacts returns {"top":[…],"all":[…]} from the phone's contacts.
func (e *Engine) Contacts() (string, error) {
	cli, err := e.client()
	if err != nil {
		return "", err
	}
	ctx, cancel := ctxTimeout(60 * time.Second)
	defer cancel()
	out := struct {
		Top []map[string]string `json:"top"`
		All []map[string]string `json:"all"`
	}{Top: []map[string]string{}, All: []map[string]string{}}
	if top, err := cli.ListTopContacts(ctx); err == nil {
		for _, c := range top.GetContacts() {
			out.Top = append(out.Top, contactToJS(c))
		}
	}
	token := ""
	for page := 0; page < 40; page++ {
		resp, err := cli.ListContacts(ctx, token)
		if err != nil {
			if page == 0 && len(out.Top) == 0 {
				return "", err
			}
			break
		}
		for _, c := range resp.GetContacts() {
			out.All = append(out.All, contactToJS(c))
		}
		token = resp.GetNextPageToken()
		if token == "" {
			break
		}
	}
	data, _ := json.Marshal(out)
	return string(data), nil
}

// StartChat opens (or makes) a chat with these numbers. numbersJSON is ["+1555…", …].
// groupName is only used for new RCS groups. Returns the chat as JSON.
func (e *Engine) StartChat(numbersJSON, groupName string) (string, error) {
	cli, err := e.client()
	if err != nil {
		return "", err
	}
	var numbers []string
	if err := json.Unmarshal([]byte(numbersJSON), &numbers); err != nil || len(numbers) == 0 {
		return "", errors.New("no numbers given")
	}
	req := &gmproto.GetOrCreateConversationRequest{}
	for _, n := range numbers {
		req.Numbers = append(req.Numbers, &gmproto.ContactNumber{MysteriousInt: 2, Number: n, Number2: n})
	}
	if len(numbers) > 1 && groupName != "" {
		req.RCSGroupName = proto.String(groupName)
	}
	ctx, cancel := ctxTimeout(45 * time.Second)
	defer cancel()
	resp, err := cli.GetOrCreateConversation(ctx, req)
	if err != nil {
		return "", err
	}
	if resp.GetStatus() == gmproto.GetOrCreateConversationResponse_CREATE_RCS && len(numbers) > 1 {
		req.CreateRCSGroup = proto.Bool(true)
		resp, err = cli.GetOrCreateConversation(ctx, req)
		if err != nil {
			return "", err
		}
	}
	c := resp.GetConversation()
	if c.GetConversationID() == "" {
		return "", fmt.Errorf("Google Messages didn't open the chat (%s)", resp.GetStatus().String())
	}
	e.rememberConv(c)
	data, _ := json.Marshal(e.convToJS(c))
	return string(data), nil
}

// LogTail returns the end of the engine's log, for troubleshooting.
func (e *Engine) LogTail(maxBytes int) string {
	data, err := os.ReadFile(filepath.Join(e.dir, "engine.log"))
	if err != nil {
		return ""
	}
	if maxBytes > 0 && len(data) > maxBytes {
		data = data[len(data)-maxBytes:]
	}
	return string(data)
}
