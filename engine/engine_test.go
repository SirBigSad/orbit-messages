package gm

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"go.mau.fi/mautrix-gmessages/pkg/libgm/gmproto"
)

type recorder struct{ kinds []string }

func (r *recorder) OnEvent(kind, data string) { r.kinds = append(r.kinds, kind) }

func TestConvertMessage(t *testing.T) {
	dir, _ := os.MkdirTemp("", "gm")
	defer os.RemoveAll(dir)
	e := NewEngine(dir, &recorder{})
	conv := &gmproto.Conversation{
		ConversationID: "c1",
		Name:           "Dana",
		Type:           gmproto.ConversationType_RCS,
		Participants: []*gmproto.Participant{
			{ID: &gmproto.SmallInfo{ParticipantID: "7", Number: "+15550142"}, FullName: "Dana"},
			{ID: &gmproto.SmallInfo{ParticipantID: "9"}, IsMe: true},
		},
		LatestMessage: &gmproto.LatestMessage{DisplayContent: "Hey", FromMe: 0},
	}
	e.rememberConv(conv)
	jc := e.convToJS(conv)
	if !jc.RCS || jc.Name != "Dana" || len(jc.People) != 2 || !e.isSelfID("9") {
		t.Fatalf("bad conv: %+v", jc)
	}
	msg := &gmproto.Message{
		MessageID:      "m1",
		ConversationID: "c1",
		ParticipantID:  "7",
		Timestamp:      1765650000000000,
		MessageStatus:  &gmproto.MessageStatus{Status: gmproto.MessageStatusType_INCOMING_COMPLETE},
		MessageInfo: []*gmproto.MessageInfo{
			{Data: &gmproto.MessageInfo_MessageContent{MessageContent: &gmproto.MessageContent{Content: "Are the parts in yet?"}}},
			{Data: &gmproto.MessageInfo_MediaContent{MediaContent: &gmproto.MediaContent{MediaID: "x", DecryptionKey: []byte{1, 2}, MimeType: "image/jpeg"}}},
		},
		Reactions: []*gmproto.ReactionEntry{
			{Data: &gmproto.ReactionData{Unicode: "❤️"}, ParticipantIDs: []string{"9", "7"}},
		},
	}
	jm := e.msgToJS(msg, false)
	if jm.FromMe || jm.Sender != "Dana" || jm.Text != "Are the parts in yet?" || jm.TS != 1765650000000 {
		t.Fatalf("bad msg: %+v", jm)
	}
	if len(jm.Media) != 1 || jm.Media[0].Key != "0102" {
		t.Fatalf("bad media: %+v", jm.Media)
	}
	if len(jm.Reactions) != 1 || jm.Reactions[0].Count != 2 || !jm.Reactions[0].Mine {
		t.Fatalf("bad reactions: %+v", jm.Reactions)
	}
	out := &gmproto.Message{MessageID: "m2", ConversationID: "c1", ParticipantID: "9",
		MessageStatus: &gmproto.MessageStatus{Status: gmproto.MessageStatusType_OUTGOING_DISPLAYED}}
	if j := e.msgToJS(out, false); !j.FromMe || j.Status != "read" {
		t.Fatalf("bad outgoing: %+v", j)
	}
}

func TestStateAndMeta(t *testing.T) {
	dir, _ := os.MkdirTemp("", "gm")
	defer os.RemoveAll(dir)
	r := &recorder{}
	e := NewEngine(dir, r)
	var st map[string]any
	if err := json.Unmarshal([]byte(e.State()), &st); err != nil || st["state"] != "unlinked" || st["linked"] != false {
		t.Fatalf("bad state: %v %v", st, err)
	}
	e.sims["5"] = &gmproto.SIMCard{SIMParticipant: &gmproto.SIMParticipant{ID: "5"},
		SIMData: &gmproto.SIMData{SIMPayload: &gmproto.SIMPayload{Two: 2, SIMNumber: 1}}}
	e.saveMeta()
	e2 := NewEngine(dir, r)
	if e2.sims["5"].GetSIMData().GetSIMPayload().GetSIMNumber() != 1 {
		t.Fatalf("sims not saved")
	}
	if err := e2.StartLink(`{"SID":"x"}`); err == nil || !strings.Contains(err.Error(), "missing") {
		t.Fatalf("expected missing cookie error, got %v", err)
	}
	if c := parseCursor(`{"id":"a","ts":5}`); c.GetLastItemID() != "a" || c.GetLastItemTimestamp() != 5 {
		t.Fatalf("bad cursor")
	}
}
