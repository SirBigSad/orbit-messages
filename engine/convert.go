package gm

// Turns Google Messages' data into small, plain JSON objects for the app's screens.

import (
	"encoding/hex"
	"encoding/json"
	"sort"
	"strings"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"go.mau.fi/mautrix-gmessages/pkg/libgm/gmproto"
)

type jsPerson struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	First  string `json:"first,omitempty"`
	Number string `json:"number,omitempty"`
	Me     bool   `json:"me,omitempty"`
	Color  string `json:"color,omitempty"`
}

type jsConv struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Group       bool       `json:"group"`
	RCS         bool       `json:"rcs"`
	Unread      bool       `json:"unread"`
	Pinned      bool       `json:"pinned,omitempty"`
	TS          int64      `json:"ts"`
	Preview     string     `json:"preview"`
	PreviewName string     `json:"previewName,omitempty"`
	FromMe      bool       `json:"fromMe,omitempty"`
	LastStatus  string     `json:"lastStatus,omitempty"`
	Color       string     `json:"color,omitempty"`
	ReadOnly    bool       `json:"readOnly,omitempty"`
	Archived    bool       `json:"archived,omitempty"`
	Hidden      bool       `json:"hidden,omitempty"`
	LatestID    string     `json:"latestId,omitempty"`
	People      []jsPerson `json:"people"`
}

type jsMedia struct {
	ID       string `json:"id"`
	Key      string `json:"key"`
	Thumb    string `json:"thumb,omitempty"`
	ThumbKey string `json:"thumbKey,omitempty"`
	Mime     string `json:"mime"`
	Name     string `json:"name,omitempty"`
	W        int64  `json:"w,omitempty"`
	H        int64  `json:"h,omitempty"`
	Size     int64  `json:"size,omitempty"`
}

type jsReaction struct {
	Emoji string `json:"emoji"`
	Count int    `json:"count"`
	Mine  bool   `json:"mine,omitempty"`
}

type jsLink struct {
	URL    string `json:"url"`
	Title  string `json:"title,omitempty"`
	Domain string `json:"domain,omitempty"`
}

type jsMsg struct {
	ID        string       `json:"id"`
	Tmp       string       `json:"tmp,omitempty"`
	Conv      string       `json:"conv"`
	TS        int64        `json:"ts"`
	From      string       `json:"from,omitempty"`
	FromMe    bool         `json:"fromMe"`
	Sender    string       `json:"sender,omitempty"`
	Status    string       `json:"status"`
	Code      int32        `json:"code"`
	Text      string       `json:"text,omitempty"`
	Subject   string       `json:"subject,omitempty"`
	Media     []jsMedia    `json:"media,omitempty"`
	Reactions []jsReaction `json:"reactions,omitempty"`
	Reply     string       `json:"reply,omitempty"`
	SMS       bool         `json:"sms,omitempty"`
	Notice    bool         `json:"notice,omitempty"`
	Link      *jsLink      `json:"link,omitempty"`
	Old       bool         `json:"old,omitempty"`
}

// statusWord gives a short word for a message's delivery state.
func statusWord(st gmproto.MessageStatusType) string {
	n := int32(st)
	switch {
	case st == gmproto.MessageStatusType_OUTGOING_DISPLAYED:
		return "read"
	case st == gmproto.MessageStatusType_OUTGOING_DELIVERED:
		return "delivered"
	case st == gmproto.MessageStatusType_OUTGOING_COMPLETE:
		return "sent"
	case st == gmproto.MessageStatusType_OUTGOING_DELETED || st == gmproto.MessageStatusType_INCOMING_DELETED:
		return "deleted"
	case st == gmproto.MessageStatusType_OUTGOING_FAILED_GENERIC ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_EMERGENCY_NUMBER ||
		st == gmproto.MessageStatusType_OUTGOING_CANCELED ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_TOO_LARGE ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_RECIPIENT_LOST_RCS ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_NO_RETRY_NO_FALLBACK ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_RECIPIENT_DID_NOT_DECRYPT ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_RECIPIENT_LOST_ENCRYPTION ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_RECIPIENT_DID_NOT_DECRYPT_NO_MORE_RETRY ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_RECIPIENT_NEGATIVE_DELIVERY ||
		st == gmproto.MessageStatusType_OUTGOING_FAILED_TO_ENCRYPT ||
		st == gmproto.MessageStatusType_OUTGOING_RESTRICTED:
		return "failed"
	case n >= 1 && n < 100:
		return "sending"
	case n >= 100 && n < 200:
		return "received"
	case n >= 200:
		return "notice"
	}
	return ""
}

func isOutgoing(st gmproto.MessageStatusType) bool {
	n := int32(st)
	return n >= 1 && n < 100
}

func (e *Engine) personName(p *gmproto.Participant) string {
	if p == nil {
		return ""
	}
	if p.GetFullName() != "" {
		return p.GetFullName()
	}
	if p.GetFirstName() != "" {
		return p.GetFirstName()
	}
	if p.GetFormattedNumber() != "" {
		return p.GetFormattedNumber()
	}
	return p.GetID().GetNumber()
}

func (e *Engine) convToJS(c *gmproto.Conversation) jsConv {
	out := jsConv{
		ID:       c.GetConversationID(),
		Name:     c.GetName(),
		Group:    c.GetIsGroupChat(),
		RCS:      c.GetType() == gmproto.ConversationType_RCS,
		Unread:   c.GetUnread(),
		Pinned:   c.GetPinned(),
		TS:       c.GetLastMessageTimestamp() / 1000,
		Color:    c.GetAvatarHexColor(),
		ReadOnly: c.GetReadOnly(),
		LatestID: c.GetLatestMessageID(),
		People:   []jsPerson{},
	}
	switch c.GetStatus() {
	case gmproto.ConversationStatus_ARCHIVED, gmproto.ConversationStatus_KEEP_ARCHIVED:
		out.Archived = true
	case gmproto.ConversationStatus_DELETED, gmproto.ConversationStatus_SPAM_FOLDER,
		gmproto.ConversationStatus_BLOCKED_FOLDER, gmproto.ConversationStatus_TRASH_FOLDER:
		out.Hidden = true
	}
	if lm := c.GetLatestMessage(); lm != nil {
		out.Preview = lm.GetDisplayContent()
		out.PreviewName = lm.GetDisplayName()
		out.FromMe = lm.GetFromMe() != 0
		if out.FromMe {
			out.LastStatus = statusWord(lm.GetLatestMessageStatus().GetStatus())
		}
	}
	for _, p := range c.GetParticipants() {
		if p.GetIsMe() {
			e.addSelfID(p.GetID().GetParticipantID())
		}
		out.People = append(out.People, jsPerson{
			ID:     p.GetID().GetParticipantID(),
			Name:   e.personName(p),
			First:  p.GetFirstName(),
			Number: firstNonEmpty(p.GetFormattedNumber(), p.GetID().GetNumber()),
			Me:     p.GetIsMe(),
			Color:  p.GetAvatarHexColor(),
		})
	}
	return out
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func mediaToJS(m *gmproto.MediaContent) jsMedia {
	out := jsMedia{
		ID:    m.GetMediaID(),
		Key:   hex.EncodeToString(m.GetDecryptionKey()),
		Mime:  m.GetMimeType(),
		Name:  m.GetMediaName(),
		W:     m.GetDimensions().GetWidth(),
		H:     m.GetDimensions().GetHeight(),
		Size:  m.GetSize(),
		Thumb: m.GetThumbnailMediaID(),
	}
	if out.Thumb != "" {
		out.ThumbKey = hex.EncodeToString(m.GetThumbnailDecryptionKey())
	}
	return out
}

func (e *Engine) msgToJS(m *gmproto.Message, old bool) jsMsg {
	st := m.GetMessageStatus().GetStatus()
	from := m.GetParticipantID()
	out := jsMsg{
		ID:     m.GetMessageID(),
		Tmp:    m.GetTmpID(),
		Conv:   m.GetConversationID(),
		TS:     m.GetTimestamp() / 1000,
		From:   from,
		FromMe: isOutgoing(st) || from == "1" || e.isSelfID(from),
		Status: statusWord(st),
		Code:   int32(st),
		SMS:    m.GetType() == 1 || m.GetType() == 2 || m.GetType() == 3,
		Notice: int32(st) >= 200,
		Old:    old,
	}
	if out.FromMe && !isOutgoing(st) {
		out.Status = "sent"
	}
	if s := m.GetSubject(); s != "" {
		out.Subject = s
	}
	if sp := m.GetSenderParticipant(); sp != nil {
		out.Sender = e.personName(sp)
	}
	if out.Sender == "" && !out.FromMe {
		out.Sender = e.senderName(out.Conv, from)
	}
	var texts []string
	for _, info := range m.GetMessageInfo() {
		switch d := info.GetData().(type) {
		case *gmproto.MessageInfo_MessageContent:
			if t := d.MessageContent.GetContent(); t != "" {
				texts = append(texts, t)
			}
		case *gmproto.MessageInfo_MediaContent:
			out.Media = append(out.Media, mediaToJS(d.MediaContent))
		case *gmproto.MessageInfo_LocationContent:
			if t := d.LocationContent.GetMessageContent().GetContent(); t != "" {
				texts = append(texts, t)
			}
			if mc := d.LocationContent.GetMediaContent(); mc != nil && mc.GetMediaID() != "" {
				out.Media = append(out.Media, mediaToJS(mc))
			}
		}
	}
	out.Text = strings.Join(texts, "\n")
	if out.Notice && out.Text == "" {
		out.Text = noticeText(st)
	}
	if lp := m.GetLinkPreview(); lp != nil && lp.GetURL() != "" {
		out.Link = &jsLink{URL: lp.GetURL(), Title: lp.GetTitle(), Domain: lp.GetDomain()}
	}
	if r := m.GetReplyMessage(); r != nil {
		out.Reply = r.GetMessageID()
	}
	counts := map[string]*jsReaction{}
	var order []string
	for _, r := range m.GetReactions() {
		emoji := r.GetData().GetUnicode()
		if emoji == "" {
			continue
		}
		jr, ok := counts[emoji]
		if !ok {
			jr = &jsReaction{Emoji: emoji}
			counts[emoji] = jr
			order = append(order, emoji)
		}
		for _, pid := range r.GetParticipantIDs() {
			jr.Count++
			if pid == "1" || e.isSelfID(pid) {
				jr.Mine = true
			}
		}
	}
	sort.SliceStable(order, func(i, j int) bool { return counts[order[i]].Count > counts[order[j]].Count })
	for _, k := range order {
		out.Reactions = append(out.Reactions, *counts[k])
	}
	return out
}

func noticeText(st gmproto.MessageStatusType) string {
	switch st {
	case gmproto.MessageStatusType_TOMBSTONE_PARTICIPANT_JOINED:
		return "Someone joined"
	case gmproto.MessageStatusType_TOMBSTONE_PARTICIPANT_LEFT:
		return "Someone left"
	case gmproto.MessageStatusType_TOMBSTONE_SELF_LEFT:
		return "You left"
	case gmproto.MessageStatusType_TOMBSTONE_RCS_GROUP_CREATED, gmproto.MessageStatusType_TOMBSTONE_MMS_GROUP_CREATED:
		return "Group created"
	case gmproto.MessageStatusType_TOMBSTONE_PROTOCOL_SWITCH_TO_TEXT:
		return "Now texting with SMS/MMS"
	case gmproto.MessageStatusType_TOMBSTONE_PROTOCOL_SWITCH_TO_RCS:
		return "Now chatting with RCS"
	case gmproto.MessageStatusType_TOMBSTONE_PROTOCOL_SWITCH_TO_ENCRYPTED_RCS,
		gmproto.MessageStatusType_TOMBSTONE_ENCRYPTED_ONE_ON_ONE_RCS_CREATED:
		return "Chats are now end-to-end encrypted"
	case gmproto.MessageStatusType_TOMBSTONE_GROUP_RENAMED_GLOBAL, gmproto.MessageStatusType_TOMBSTONE_GROUP_RENAMED_LOCAL:
		return "Group renamed"
	}
	return ""
}

func contactToJS(c *gmproto.Contact) map[string]string {
	num := c.GetNumber()
	return map[string]string{
		"id":     c.GetContactID(),
		"name":   firstNonEmpty(c.GetName(), c.GetNameAgain()),
		"number": firstNonEmpty(num.GetFormattedNumber(), num.GetNumber()),
		"raw":    firstNonEmpty(num.GetNumber(), num.GetNumber2()),
		"color":  c.GetAvatarHexColor(),
	}
}

func protoJSONMarshal(m proto.Message) (json.RawMessage, error) {
	return protojson.Marshal(m)
}

func protoJSONUnmarshal(data []byte, m proto.Message) error {
	return protojson.UnmarshalOptions{DiscardUnknown: true}.Unmarshal(data, m)
}
