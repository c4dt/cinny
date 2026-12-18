/*
Trellis: the adapter to Cinny's message rendering.
SPDX-License-Identifier: AGPL-3.0-only

Renders one event with Cinny's own components, so that media, reactions, edits, replies
and the message menu behave as in Cinny. The wiring follows renderMatrixEvent() in
src/app/features/room/thread-view/TimelineView.tsx; compare with that file when an upstream
merge breaks this one.
*/
import React, {
  MouseEventHandler,
  MutableRefObject,
  ReactNode,
  RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAtomValue, useStore } from 'jotai';
import { ReactEditor } from 'slate-react';
import { Editor, Transforms } from 'slate';
import { Text, config } from 'folds';
import { Reply, RedactedContent } from '../../components/message';
import { fallbackReply, getLatestEditEvent, getReplyId } from '../../utils/room';
import { useSettings } from '../../state/hooks/settings';
import { MessageLayout } from '../../state/settings';
import { Reactions, Message } from '../room/message';
import { usePowerLevelsContext } from '../../hooks/usePowerLevels';
import { MessageEvent, StateEvent } from '../../../types/matrix/room';
import { RenderMessageContent } from '../../components/RenderMessageContent';
import { useImagePackRooms } from '../../hooks/useImagePackRooms';
import { useIsDirectRoom, useRoom } from '../../hooks/useRoom';
import { useRoomCreators } from '../../hooks/useRoomCreators';
import { useRoomPermissions } from '../../hooks/useRoomPermissions';
import { useAccessiblePowerTagColors, useGetMemberPowerTag } from '../../hooks/useMemberPowerTag';
import { useTheme } from '../../hooks/useTheme';
import { useRoomCreatorsTag } from '../../hooks/useRoomCreatorsTag';
import { usePowerLevelTags, usePowerLevelTagsState } from '../../hooks/usePowerLevelTags';
import { useObservableValue } from '../../hooks/useObservableValue';
import { useClient } from '../../hooks/useClient';
import { useRoomMembersAPI, useRoomMembersAPIWithCache } from '../../hooks/useRoomMembers';
import { useGetRoomName } from '../../hooks/storage/useGetRoomName';
import { useRoomHeroes } from '../../hooks/storage/useRoomHeros';
import {
  useTimelineRelations,
  useUpArrowEdit,
  useUserClickHandler,
  useUsernameClickHandler,
} from '../room/hooks/useTimeline';
import { rContent } from '../../../client/reader';
import { ComboDivider } from '../room/components';
import { useMessageParserOptions } from '../../hooks/useMessageParserOptions';
import { MessageContent } from '../../components/MessageContent';
import { MessageEditor } from '../room/message/MessageEditor';
import { useSendReaction } from '../room/hooks/useSendReaction';
import { isEmptyEditor, useEditor } from '../../components/editor';
import {
  composerToDraftAtom,
  composerToReplyDraftAtom,
  getComposerId,
} from '../../state/room/roomInputDrafts';
import { RoomInput } from '../room/RoomInput';
import { RoomInputPlaceholder } from '../room/RoomInputPlaceholder';
import { useCanMessage } from '../room/hooks/useCanMessage';
import { useEditorAutoFocus } from '../room/hooks/useEditorAutoFocus';
import type { TrellisEvent, TrellisTimeline } from './cinny';

/** A composer's editor (Slate). */
export type TrellisEditor = Editor;

/** A new editor for a topic's composer. It lives as long as the calling component. */
export const useTopicEditor = (): TrellisEditor => useEditor();

/**
 * Cinny's RoomView shares one flag with its thread view to decide which composer gets the
 * keys when the user just starts typing. While the calling component is mounted, the flag
 * says "not the room's composer".
 */
export type TrellisFocusRef = MutableRefObject<boolean>;

type TopicComposerProps = {
  editor: TrellisEditor;
  /** The thread the messages go to. */
  threadId: string;
  /** Files dropped on this element are attached. */
  containerRef: RefObject<HTMLElement>;
  focusRef: TrellisFocusRef;
};

/** Cinny's composer, sending into a thread. Typing anywhere on the page focuses it. The
    thread may change while it is shown; see useMessageRenderer() for what happens to the
    text typed so far. */
export function TopicComposer({ editor, threadId, containerRef, focusRef }: TopicComposerProps) {
  const canMessage = useCanMessage();

  useEffect(() => {
    // eslint-disable-next-line no-param-reassign
    focusRef.current = true;
    return () => {
      // eslint-disable-next-line no-param-reassign
      focusRef.current = false;
    };
  }, [focusRef]);
  useEditorAutoFocus(editor, focusRef, true);

  if (!canMessage) {
    return (
      <RoomInputPlaceholder
        style={{ padding: config.space.S200 }}
        alignItems="Center"
        justifyContent="Center"
      >
        <Text align="Center">You do not have permission to post in this room</Text>
      </RoomInputPlaceholder>
    );
  }
  return <RoomInput editor={editor} fileDropContainerRef={containerRef} threadId={threadId} />;
}

export type MessageRenderer = {
  /**
   * @param collapse leave out avatar and name (same sender as the message above).
   * @param highlight mark the message, e.g. after jumping to it.
   */
  message: (event: TrellisEvent, collapse: boolean, highlight: boolean) => ReactNode;
  dayDivider: (ts: number) => ReactNode;
  /** The thread the composer has to send to now. */
  sendThread: string;
  /** The user is answering one message (Cinny's "Reply"); sendThread is that message's. */
  replying: boolean;
  /** Send to this thread from now on (the user's choice). Text already typed moves along. */
  sendTo: (threadId: string) => void;
  /** The same, but only while nothing is typed and no message is being answered. */
  follow: (threadId: string) => void;
};

/**
 * @param editor the composer that "reply" and "edit last message" belong to.
 * @param threadId the thread that composer sends to at first; see sendTo() and follow().
 * @param replyThreadOf the thread an answer to the given message goes to.
 * @param onOpenEvent called with an event id when the user clicks the quoted message above
 * a reply.
 */
export function useMessageRenderer(
  timeline: TrellisTimeline,
  editor: TrellisEditor,
  threadId: string,
  replyThreadOf: (eventId: string) => string,
  onOpenEvent: (eventId: string) => void
): MessageRenderer {
  const ct = useClient();
  const roomId = useRoom();
  const encryptedRooms = useObservableValue(ct.encryptedRooms);

  const {
    hideActivity,
    messageLayout,
    messageSpacing,
    legacyUsernameColor,
    mediaAutoLoad,
    urlPreview,
    encUrlPreview,
    developerTools,
    hour24Clock,
    dateFormatString,
    bubbleOwnRight,
  } = useSettings();

  const direct = useIsDirectRoom();
  const showUrlPreview = encryptedRooms.has(roomId) ? encUrlPreview : urlPreview;

  const powerLevels = usePowerLevelsContext();
  const creators = useRoomCreators(roomId);

  const getRoomHeroes = useRoomHeroes();
  const getRoomName = useGetRoomName(getRoomHeroes);

  const membersAPI = useRoomMembersAPIWithCache(roomId, useRoomMembersAPI());
  const creatorsTag = useRoomCreatorsTag();
  const powerLevelTagsState = usePowerLevelTagsState(roomId);
  const powerLevelTags = usePowerLevelTags(powerLevels, powerLevelTagsState.value);
  const getMemberPowerTag = useGetMemberPowerTag(creators, powerLevels);

  const theme = useTheme();
  const accessiblePowerTagColors = useAccessiblePowerTagColors(
    theme.kind,
    creatorsTag,
    powerLevelTags
  );

  const permissions = useRoomPermissions(creators, powerLevels);
  const canRedact = permissions.action('redact', ct.session.userId);
  const canDeleteOwn = permissions.event(MessageEvent.RoomRedaction, ct.session.userId);
  const canSendReaction = permissions.event(MessageEvent.Reaction, ct.session.userId);
  const canPinEvent = permissions.stateEvent(StateEvent.RoomPinnedEvents, ct.session.userId);
  const [editId, setEditId] = useState<string>();

  const imagePackRooms = useImagePackRooms(roomId);

  const { linkifyOpts, htmlReactParserOptions, htmlReactParserInlineOptions } =
    useMessageParserOptions(roomId, getRoomName, membersAPI.getName);

  const { redacted, reactions, edits } = useTimelineRelations(timeline);

  useUpArrowEdit(editor, setEditId);

  const handleUserClick = useUserClickHandler();
  const handleUsernameClick = useUsernameClickHandler(editor);

  /* Where the composer sends. Cinny's composer sends to one thread and keeps its drafts
     per thread; here the thread changes: the caller chooses it (sendTo, follow), and an
     answer follows the answered message (Cinny's useReplyClickHandler() would always
     answer in the composer's thread) until it is sent or cancelled. Text already typed
     moves along. */
  const store = useStore();
  const [base, setBase] = useState(threadId);
  const [replyAt, setReplyAt] = useState<string>();
  const sendThread = replyAt ?? base;
  const baseRef = useRef(base);
  baseRef.current = base;
  const replyAtRef = useRef(replyAt);
  replyAtRef.current = replyAt;
  const replyDraft = useAtomValue(composerToReplyDraftAtom(getComposerId(roomId, sendThread)));

  /* Text already typed has to move along. When its thread changes, Cinny's composer stores
     the text as the old thread's draft and empties the editor (an effect clean-up, so only
     after the render). The text is therefore fetched from that draft afterwards, in the
     effect below, which runs after the composer's. */
  const movedFrom = useRef<string>();
  const moveText = useCallback(
    (from: string, to: string) => {
      if (from === to) return;
      store.set(composerToReplyDraftAtom(getComposerId(roomId, from)), undefined);
      /* several moves before the effect runs: the text is still where it first was */
      movedFrom.current ??= from;
    },
    [store, roomId]
  );
  useEffect(() => {
    const from = movedFrom.current;
    movedFrom.current = undefined;
    if (from === undefined || from === sendThread) return;
    const draftAtom = composerToDraftAtom(getComposerId(roomId, from));
    const text = store.get(draftAtom);
    if (!text) return;
    store.set(draftAtom, undefined);
    Transforms.insertFragment(editor, text, { at: Editor.end(editor, []) });
    Transforms.select(editor, Editor.end(editor, []));
  }, [sendThread, store, roomId, editor]);

  const sendTo = useCallback(
    (to: string) => {
      if (!replyAtRef.current) moveText(baseRef.current, to);
      baseRef.current = to;
      setBase(to);
      setTimeout(() => ReactEditor.focus(editor), 100);
    },
    [moveText, editor]
  );

  const follow = useCallback(
    (to: string) => {
      if (replyAtRef.current || !isEmptyEditor(editor)) return;
      baseRef.current = to;
      setBase(to);
    },
    [editor]
  );

  const handleReplyClick: MouseEventHandler<HTMLButtonElement> = useCallback(
    (evt) => {
      const eventId = evt.currentTarget.getAttribute('data-event-id');
      const userId = evt.currentTarget.getAttribute('data-sender-id');
      if (!eventId || !userId) return;
      const to = replyThreadOf(eventId);
      moveText(replyAtRef.current ?? baseRef.current, to);
      replyAtRef.current = to;
      setReplyAt(to);
      store.set(composerToReplyDraftAtom(getComposerId(roomId, to)), { userId, eventId });
      setTimeout(() => ReactEditor.focus(editor), 100);
    },
    [replyThreadOf, moveText, store, roomId, editor]
  );

  /* the reply was sent or cancelled: back to where the composer was */
  useEffect(() => {
    if (replyAt === undefined || replyDraft) return;
    moveText(replyAt, baseRef.current);
    replyAtRef.current = undefined;
    setReplyAt(undefined);
  }, [replyAt, replyDraft, moveText]);

  /* do not leave a reply behind in a composer that is gone */
  useEffect(
    () => () => {
      const at = replyAtRef.current;
      if (at) store.set(composerToReplyDraftAtom(getComposerId(roomId, at)), undefined);
    },
    [store, roomId]
  );
  const { reactionSender, handleAddReaction } = useSendReaction(reactions, redacted);

  const handleEdit = useCallback(
    (editEvtId?: string) => {
      if (editEvtId) {
        setEditId(editEvtId);
        return;
      }
      setEditId(undefined);
      ReactEditor.focus(editor);
    },
    [editor]
  );

  const message = (event: TrellisEvent, collapse: boolean, highlight: boolean) => {
    const reactionEvents = reactions.get(event.event_id)?.filter((r) => !redacted.has(r.event_id));
    const reactionSenderTarget =
      reactionSender?.localEvent.original.content['m.relates_to'].event_id === event.event_id;

    const editEvents = edits.get(event.event_id);
    const editedEvent = getLatestEditEvent(event, editEvents, redacted);

    /* a thread reply names the previous message only as a fallback for old clients */
    const replyEventId = fallbackReply(event.content) ? undefined : getReplyId(event.content);
    const replyJSX = replyEventId ? (
      <Reply
        roomId={roomId}
        eventId={replyEventId}
        onClick={onOpenEvent}
        onUserClick={handleUserClick}
        getMemberPowerTag={getMemberPowerTag}
        accessibleTagColors={accessiblePowerTagColors}
        legacyUsernameColor={legacyUsernameColor || direct}
        getMemberName={membersAPI.getName}
        timeline={timeline}
        htmlReactParserOptions={htmlReactParserInlineOptions}
        linkifyOpts={linkifyOpts}
      />
    ) : null;

    const reactionJSX = (reactionSenderTarget ||
      (reactionEvents && reactionEvents?.length > 0)) && (
      <Reactions
        style={{ marginTop: config.space.S200 }}
        roomId={roomId}
        reactions={reactionEvents ?? []}
        reactionSender={reactionSenderTarget ? reactionSender : undefined}
        eventId={event.event_id}
        canSendReaction={canSendReaction}
        canRedactReaction={canRedact || canDeleteOwn}
      />
    );

    return (
      <Message
        key={event.event_id}
        data-message-id={event.event_id}
        data-sender-id={event.sender}
        event={event}
        membersAPI={membersAPI}
        messageSpacing={messageSpacing}
        messageLayout={messageLayout}
        collapse={collapse}
        highlight={highlight}
        selected={replyDraft?.eventId === event.event_id}
        edit={editId === event.event_id}
        canDelete={canRedact || (canDeleteOwn && event.sender === ct.session.userId)}
        canSendReaction={canSendReaction}
        canPinEvent={canPinEvent}
        imagePackRooms={imagePackRooms}
        reactionEvents={reactionEvents && reactionEvents.length > 0 ? reactionEvents : undefined}
        onUserClick={handleUserClick}
        onUsernameClick={handleUsernameClick}
        onReplyClick={handleReplyClick}
        onReactionToggle={handleAddReaction}
        onEditId={handleEdit}
        redacted={redacted.has(event.event_id)}
        hideReadReceipts={hideActivity}
        showDeveloperTools={developerTools}
        memberPowerTag={getMemberPowerTag(event.sender)}
        accessibleTagColors={accessiblePowerTagColors}
        legacyUsernameColor={legacyUsernameColor || direct}
        hour24Clock={hour24Clock}
        dateFormatString={dateFormatString}
        bubbleOwnRight={bubbleOwnRight}
      >
        {replyJSX}
        {redacted.has(event.event_id) ? (
          <RedactedContent />
        ) : (
          <MessageContent
            event={event}
            editedEvent={editedEvent}
            roomId={roomId}
            decryptionManager={ct.decryption}
          >
            {(contentEvent) =>
              editId === event.event_id ? (
                <MessageEditor
                  style={{ maxWidth: '100%', width: '100vw' }}
                  roomId={roomId}
                  eventId={event.event_id}
                  contentEvent={contentEvent}
                  imagePackRooms={imagePackRooms}
                  onCancel={handleEdit}
                />
              ) : (
                <RenderMessageContent
                  displayName={membersAPI.getName(event.sender)}
                  eventType={contentEvent.type}
                  ts={event.origin_server_ts}
                  edited={!!editedEvent}
                  content={rContent.newContent(contentEvent.content) ?? contentEvent.content}
                  mediaAutoLoad={mediaAutoLoad}
                  urlPreview={showUrlPreview}
                  htmlReactParserOptions={htmlReactParserOptions}
                  linkifyOpts={linkifyOpts}
                  outlineAttachment={messageLayout === MessageLayout.Bubble}
                />
              )
            }
          </MessageContent>
        )}
        {reactionJSX}
      </Message>
    );
  };

  const dayDivider = (ts: number) => <ComboDivider messageSpacing={messageSpacing} ts={ts} />;

  return {
    message,
    dayDivider,
    sendThread,
    replying: replyAt !== undefined,
    sendTo,
    follow,
  };
}
