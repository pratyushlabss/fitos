"use client";

import type { PostComment } from "@fitos/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { useAuth } from "@/components/auth/AuthProvider";
import { PostCard } from "@/components/social/PostCard";
import { ReportSheet } from "@/components/social/ReportSheet";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { PullToRefresh } from "@/components/ui/PullToRefresh";
import { SectionCard } from "@/components/ui/SectionCard";
import { EmptyState, ErrorState, QueryView, SkeletonList } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { addComment, deleteComment, editComment, getPost, listComments, subscribeToPostActivity } from "@/lib/data/social";
import { timeAgo } from "@/lib/logic/format";

export default function PostPage() {
  return (
    <Suspense fallback={<SkeletonList rows={2} height="h-48" />}>
      <PostDetail />
    </Suspense>
  );
}

function PostDetail() {
  const id = useSearchParams().get("id") ?? "";
  const { userId } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);

  const post = useQuery({ queryKey: ["feed", "post", id], queryFn: () => getPost(id), enabled: Boolean(id) });
  const comments = useQuery({ queryKey: ["comments", id], queryFn: () => listComments(id), enabled: Boolean(id) });

  useEffect(() => {
    if (!id) return;
    return subscribeToPostActivity(id, () => {
      void queryClient.invalidateQueries({ queryKey: ["comments", id] });
      void queryClient.invalidateQueries({ queryKey: ["feed", "post", id] });
    });
  }, [id, queryClient]);

  const add = useMutation({
    mutationFn: ({ text, parentId }: { text: string; parentId: string | null }) => addComment(id, text, parentId),
    onMutate: ({ text, parentId }) => {
      setBody("");
      setReplyTo(null);
      const optimistic: PostComment = {
        id: `pending-${Date.now()}`,
        post_id: id,
        user_id: userId ?? "",
        body: text,
        created_at: new Date().toISOString(),
        parent_id: parentId,
        profiles: null,
      };
      queryClient.setQueryData<PostComment[]>(["comments", id], (current) => [...(current ?? []), optimistic]);
    },
    onError: (error, { text }) => {
      setBody(text);
      toast(error.message, "error");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["comments", id] });
      void queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  const edit = useMutation({
    mutationFn: ({ commentId, text }: { commentId: string; text: string }) => editComment(commentId, text),
    onSuccess: () => {
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ["comments", id] });
    },
    onError: (error) => toast(error.message, "error"),
  });

  const remove = useMutation({
    mutationFn: deleteComment,
    onMutate: (commentId) =>
      queryClient.setQueryData<PostComment[]>(["comments", id], (current) => (current ?? []).filter((comment) => comment.id !== commentId)),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["comments", id] });
      void queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  if (!id) return <ErrorState message="No post selected." />;

  return (
    <PullToRefresh onRefresh={() => Promise.all([post.refetch(), comments.refetch()])}>
      <button onClick={() => router.back()} className="mb-5 inline-flex items-center gap-2 text-sm text-slate-400">
        <ArrowLeft size={16} /> Back
      </button>
      <div className="space-y-5">
        <QueryView
          query={post}
          skeleton={<SkeletonList rows={1} height="h-56" />}
          isEmpty={(data) => data === null}
          empty={<ErrorState message="This post was deleted or is not visible to you." />}
        >
          {(data) => (data ? <PostCard post={data} linkToPost={false} /> : null)}
        </QueryView>

        {post.data ? (
          <SectionCard title={`Comments${comments.data ? ` · ${comments.data.length}` : ""}`}>
            <QueryView
              query={comments}
              skeleton={<SkeletonList rows={2} height="h-12" />}
              isEmpty={(data) => data.length === 0}
              empty={<EmptyState title="No comments yet" body="Say something encouraging." />}
            >
              {(data) => {
                const top = data.filter((c) => !c.parent_id);
                const repliesOf = (parent: string) => data.filter((c) => c.parent_id === parent);
                const row = (comment: PostComment, reply: boolean) => {
                  const mine = comment.user_id === userId;
                  const pending = comment.id.startsWith("pending-");
                  const canDelete = mine || post.data?.user_id === userId;
                  const isEditing = editing?.id === comment.id;
                  return (
                    <li key={comment.id} className={`flex gap-2.5 ${reply ? "ml-10" : ""} ${pending ? "opacity-60" : ""}`}>
                      <Link href={`/social/profile?id=${comment.user_id}`} className="shrink-0">
                        <Avatar name={comment.profiles?.display_name ?? "You"} url={comment.profiles?.avatar_url} size="sm" />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <div className="rounded-2xl bg-surface-2 px-3 py-2">
                          <div className="flex items-center justify-between gap-2 text-xs text-muted">
                            <span className="truncate font-medium text-fg">{mine ? "You" : comment.profiles?.display_name}</span>
                            <span className="shrink-0">
                              {timeAgo(comment.created_at)}
                              {comment.edited_at ? " · edited" : ""}
                            </span>
                          </div>
                          {isEditing ? (
                            <form
                              className="mt-1 flex gap-2"
                              onSubmit={(event) => {
                                event.preventDefault();
                                if (editing.text.trim()) edit.mutate({ commentId: comment.id, text: editing.text });
                              }}
                            >
                              <input autoFocus value={editing.text} onChange={(event) => setEditing({ id: comment.id, text: event.target.value.slice(0, 1000) })} className="min-w-0 flex-1 rounded-lg border border-line bg-transparent px-2 py-1.5 text-base text-fg outline-none" />
                              <button type="submit" className="press text-xs font-semibold text-fg" disabled={edit.isPending}>
                                Save
                              </button>
                              <button type="button" className="press text-xs text-muted" onClick={() => setEditing(null)}>
                                Cancel
                              </button>
                            </form>
                          ) : (
                            <p className="selectable mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-fg">{comment.body}</p>
                          )}
                        </div>
                        {!pending && !isEditing ? (
                          <div className="mt-1 flex items-center gap-4 px-2 text-[11px] font-medium text-muted">
                            <button className="press min-h-[28px]" onClick={() => setReplyTo(reply ? data.find((c) => c.id === comment.parent_id) ?? comment : comment)}>
                              Reply
                            </button>
                            {mine ? (
                              <button className="press min-h-[28px]" onClick={() => setEditing({ id: comment.id, text: comment.body })}>
                                Edit
                              </button>
                            ) : (
                              <button className="press min-h-[28px]" onClick={() => setReporting(comment.id)}>
                                Report
                              </button>
                            )}
                            {canDelete ? (
                              <button className="press ml-auto min-h-[28px] p-1" aria-label="Delete comment" onClick={() => window.confirm("Delete this comment?") && remove.mutate(comment.id)}>
                                <Trash2 size={13} />
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                };
                return <ul className="space-y-3">{top.flatMap((comment) => [row(comment, false), ...repliesOf(comment.id).map((r) => row(r, true))])}</ul>;
              }}
            </QueryView>
            {replyTo ? (
              <div className="mt-4 flex items-center justify-between rounded-xl bg-surface-2 px-3 py-1.5 text-xs text-muted">
                <span className="truncate">Replying to {replyTo.user_id === userId ? "yourself" : replyTo.profiles?.display_name}</span>
                <button className="press p-1" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>
                  <X size={14} />
                </button>
              </div>
            ) : null}
            <form
              className={`${replyTo ? "mt-2" : "mt-4"} flex gap-2`}
              onSubmit={(event) => {
                event.preventDefault();
                if (body.trim()) add.mutate({ text: body.trim(), parentId: replyTo?.id ?? null });
              }}
            >
              <input
                value={body}
                onChange={(event) => setBody(event.target.value.slice(0, 1000))}
                placeholder={replyTo ? "Write a reply" : "Add a comment"}
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-base text-white outline-none placeholder:text-slate-600 focus:border-emerald-300/40"
              />
              <Button type="submit" aria-label="Send comment" disabled={!body.trim()}>
                <Send size={16} />
              </Button>
            </form>
          </SectionCard>
        ) : null}
      </div>
      <ReportSheet target={reporting ? { type: "comment", id: reporting } : null} onClose={() => setReporting(null)} />
    </PullToRefresh>
  );
}
