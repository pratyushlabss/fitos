"use client";

import type { ChatMessage } from "@fitos/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/ui/Avatar";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { listConversations, listMessages, markConversationRead, sendMessage, subscribeToMessages } from "@/lib/data/messaging";

export default function ThreadPage() {
  return (
    <Suspense fallback={<SkeletonList rows={5} height="h-12" />}>
      <Thread />
    </Suspense>
  );
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function Thread() {
  const id = useSearchParams().get("id") ?? "";
  const { userId } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const key = ["messages", id];

  const conversations = useQuery({ queryKey: ["conversations"], queryFn: listConversations });
  const other = conversations.data?.find((conversation) => conversation.conversation_id === id);
  const messages = useQuery({ queryKey: key, queryFn: () => listMessages(id), enabled: Boolean(id) });

  useEffect(() => {
    if (!id) return;
    void markConversationRead(id).then(() => queryClient.invalidateQueries({ queryKey: ["conversations"] }));
    return subscribeToMessages(id, (message) => {
      queryClient.setQueryData<ChatMessage[]>(["messages", id], (current) => {
        const list = current ?? [];
        if (list.some((item) => item.id === message.id)) return list;
        return [...list.filter((item) => !(item.id.startsWith("pending-") && item.body === message.body && message.sender_id === userId)), message];
      });
      if (message.sender_id !== userId) void markConversationRead(id).then(() => queryClient.invalidateQueries({ queryKey: ["conversations"] }));
    });
  }, [id, queryClient, userId]);

  const loaded = useRef(false);
  useEffect(() => {
    if (!messages.data?.length) return;
    // Jump on first load, glide for new messages.
    bottom.current?.scrollIntoView({ block: "end", behavior: loaded.current ? "smooth" : "auto" });
    loaded.current = true;
  }, [messages.data?.length]);

  const send = useMutation({
    mutationFn: (text: string) => sendMessage(id, text),
    onMutate: (text) => {
      setBody("");
      const pending: ChatMessage = { id: `pending-${Date.now()}`, conversation_id: id, sender_id: userId ?? "", body: text, created_at: new Date().toISOString() };
      queryClient.setQueryData<ChatMessage[]>(key, (current) => [...(current ?? []), pending]);
      return pending.id;
    },
    onSuccess: (saved, _text, pendingId) => {
      queryClient.setQueryData<ChatMessage[]>(key, (current) => {
        const list = (current ?? []).filter((item) => item.id !== pendingId);
        return list.some((item) => item.id === saved.id) ? list : [...list, saved];
      });
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
    onError: (error, text, pendingId) => {
      queryClient.setQueryData<ChatMessage[]>(key, (current) => (current ?? []).filter((item) => item.id !== pendingId));
      setBody(text);
      toast(error.message, "error");
    },
  });

  if (!id) return <ErrorState message="No conversation selected." />;

  const list = messages.data ?? [];
  const first = other?.display_name?.split(" ")[0] ?? "";

  return (
    <div className="flex flex-col pb-24">
      {/* Glass header that stays put while the conversation scrolls under it. */}
      <div className="glass sticky top-[calc(env(safe-area-inset-top)+0.5rem)] z-10 -mx-1 mb-4 flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4">
        <Link href="/chat" className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg" aria-label="Back to messages">
          <ArrowLeft size={18} />
        </Link>
        {other ? (
          <Link href={`/social/profile?id=${other.other_user_id}`} className="flex min-w-0 items-center gap-2.5">
            <Avatar name={other.display_name} url={other.avatar_url} size="sm" />
            <span className="min-w-0 leading-tight">
              <strong className="block truncate text-sm text-fg">{other.display_name}</strong>
              <span className="text-[11px] text-muted">@{other.username}</span>
            </span>
          </Link>
        ) : (
          <span className="text-sm text-muted">Conversation</span>
        )}
      </div>

      <div className="flex-1">
        {messages.isPending ? (
          <SkeletonList rows={5} height="h-12" />
        ) : messages.isError ? (
          <ErrorState message={messages.error.message} onRetry={() => void messages.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title="No messages yet" body="Say hi, share a PR, or plan your next session." />
        ) : (
          list.map((message, i) => {
            const mine = message.sender_id === userId;
            const prev = list[i - 1];
            const next = list[i + 1];
            const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(message.created_at).toDateString();
            // Consecutive messages from one sender within 5 minutes form a group: tight spacing, one timestamp.
            const joinsPrev = !newDay && prev?.sender_id === message.sender_id && Date.parse(message.created_at) - Date.parse(prev.created_at) < 300_000;
            const joinsNext = next && next.sender_id === message.sender_id && new Date(next.created_at).toDateString() === new Date(message.created_at).toDateString() && Date.parse(next.created_at) - Date.parse(message.created_at) < 300_000;
            const pending = message.id.startsWith("pending-");
            return (
              <div key={message.id}>
                {newDay ? <p className="num my-3 text-center text-[10px] uppercase tracking-[0.14em] text-muted">{dayLabel(message.created_at)}</p> : null}
                <div className={`flex ${mine ? "justify-end" : "justify-start"} ${joinsPrev ? "mt-0.5" : "mt-2.5"}`}>
                  <div
                    className={`max-w-[78%] px-3.5 py-2 ${mine ? "bg-max text-bg" : "bg-surface-2 text-fg"} ${pending ? "opacity-60" : ""} ${
                      mine ? `rounded-[20px] ${joinsNext ? "rounded-br-md" : "rounded-br-[6px]"} ${joinsPrev ? "rounded-tr-md" : ""}` : `rounded-[20px] ${joinsNext ? "rounded-bl-md" : "rounded-bl-[6px]"} ${joinsPrev ? "rounded-tl-md" : ""}`
                    }`}
                  >
                    <p className="selectable whitespace-pre-wrap break-words text-[15px] leading-[1.35]">{message.body}</p>
                  </div>
                </div>
                {!joinsNext ? <p className={`num mt-1 px-1 text-[10px] text-muted ${mine ? "text-right" : "text-left"}`}>{pending ? "Sending…" : formatTime(message.created_at)}</p> : null}
              </div>
            );
          })
        )}
        <div ref={bottom} />
      </div>

      <form
        className="glass fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom))] z-20 mx-auto flex w-[calc(100%-24px)] max-w-[406px] gap-2 rounded-[26px] p-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (body.trim() && !send.isPending) send.mutate(body.trim());
        }}
      >
        <input
          value={body}
          onChange={(event) => setBody(event.target.value.slice(0, 4000))}
          placeholder={first ? `Message ${first}` : "Message"}
          enterKeyHint="send"
          className="min-w-0 flex-1 rounded-full bg-transparent px-3.5 py-2.5 text-base text-fg outline-none placeholder:text-muted"
        />
        <button type="submit" aria-label="Send message" disabled={!body.trim()} className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-max text-bg transition-opacity disabled:opacity-30">
          <Send size={17} />
        </button>
      </form>
    </div>
  );
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}
