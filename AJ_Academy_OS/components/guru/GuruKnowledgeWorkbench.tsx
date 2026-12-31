"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { TableSearchBar } from "@/components/ui/TableSearchBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateTimeIST } from "@/lib/datetime";
import {
  GURU_CONTENT_MAX,
  GURU_KNOWLEDGE_CATEGORIES,
  GURU_KNOWLEDGE_CATEGORY_LABELS,
  GURU_KNOWLEDGE_STATUSES,
  GURU_KNOWLEDGE_STATUS_LABELS,
  GURU_TITLE_MAX,
  type GuruKnowledgeCategory,
  type GuruKnowledgeEntry,
  type GuruKnowledgeStatus,
} from "@/types/guru-knowledge";

type FormState = {
  title: string;
  category: GuruKnowledgeCategory;
  content: string;
  status: GuruKnowledgeStatus;
};

const EMPTY_FORM: FormState = {
  title: "",
  category: "company_profile",
  content: "",
  status: "draft",
};

const selectClass =
  "h-10 w-full rounded-xl border border-[#e8dcc8] bg-white px-3 text-sm text-[#3d3428] outline-none focus-visible:border-[#c9a227] focus-visible:ring-3 focus-visible:ring-[#c9a227]/25";

function editorLabel(entry: GuruKnowledgeEntry | null): string {
  const profile = entry?.updated_by_profile ?? entry?.created_by_profile;
  if (profile?.full_name?.trim()) return profile.full_name.trim();
  if (profile?.email?.trim()) return profile.email.trim();
  return "Unknown editor";
}

function formsEqual(a: FormState, b: FormState): boolean {
  return a.title === b.title && a.category === b.category && a.content === b.content && a.status === b.status;
}

function statusBadgeVariant(status: GuruKnowledgeStatus): "default" | "secondary" | "outline" {
  if (status === "published") return "default";
  if (status === "draft") return "secondary";
  return "outline";
}

export function GuruKnowledgeWorkbench() {
  const [entries, setEntries] = useState<GuruKnowledgeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<GuruKnowledgeEntry | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | GuruKnowledgeStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | GuruKnowledgeCategory>("all");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [currentEntry, setCurrentEntry] = useState<GuruKnowledgeEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [savedForm, setSavedForm] = useState<FormState>(EMPTY_FORM);
  const [revision, setRevision] = useState<number | null>(null);

  const editorOpen = creating || Boolean(selectedId);
  const dirty = editorOpen && !formsEqual(form, savedForm);

  const confirmDiscard = useCallback(() => {
    if (!dirty) return true;
    return window.confirm("You have unsaved changes. Discard them?");
  }, [dirty]);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    const qs = params.toString();
    const res = await fetch(`/api/admin/guru${qs ? `?${qs}` : ""}`);
    const payload = (await res.json()) as { entries?: GuruKnowledgeEntry[]; error?: string };
    if (!res.ok) {
      setEntries([]);
      setError(payload.error ?? "Could not load knowledge entries.");
      setLoading(false);
      return;
    }
    const nextEntries = payload.entries ?? [];
    setEntries(nextEntries);
    setCurrentEntry((prev) => {
      if (!prev) return prev;
      return nextEntries.find((entry) => entry.id === prev.id) ?? prev;
    });
    setLoading(false);
  }, [categoryFilter, search, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEntries();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [loadEntries]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const link = target?.closest("a");
      if (!link || link.target === "_blank") return;
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      if (!window.confirm("You have unsaved changes. Leave this page?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const applyEntry = (entry: GuruKnowledgeEntry) => {
    const next: FormState = {
      title: entry.title,
      category: entry.category,
      content: entry.content,
      status: entry.status,
    };
    setCreating(false);
    setSelectedId(entry.id);
    setCurrentEntry(entry);
    setForm(next);
    setSavedForm(next);
    setRevision(entry.revision);
    setConflict(null);
    setFieldError(null);
  };

  const startCreate = () => {
    if (!confirmDiscard()) return;
    setCreating(true);
    setSelectedId(null);
    setCurrentEntry(null);
    setForm(EMPTY_FORM);
    setSavedForm(EMPTY_FORM);
    setRevision(null);
    setConflict(null);
    setFieldError(null);
    setSuccess(null);
  };

  const selectEntry = (entry: GuruKnowledgeEntry) => {
    if (entry.id === selectedId && !creating) return;
    if (!confirmDiscard()) return;
    applyEntry(entry);
    setSuccess(null);
  };

  const validateForm = (status: GuruKnowledgeStatus): string | null => {
    if (!form.title.trim()) return "Title is required.";
    if (form.title.trim().length > GURU_TITLE_MAX) return `Title must be ${GURU_TITLE_MAX} characters or fewer.`;
    if (form.content.length > GURU_CONTENT_MAX) {
      return `Content must be ${GURU_CONTENT_MAX.toLocaleString()} characters or fewer.`;
    }
    if (status === "published" && !form.content.trim()) return "Published entries need content.";
    return null;
  };

  const saveEntry = async (status: GuruKnowledgeStatus) => {
    const validation = validateForm(status);
    if (validation) {
      setFieldError(validation);
      setSuccess(null);
      return;
    }
    setSaving(true);
    setFieldError(null);
    setError(null);
    setSuccess(null);
    setConflict(null);

    const payload = {
      title: form.title.trim(),
      category: form.category,
      content: form.content,
      status,
      expected_revision: revision ?? undefined,
    };

    const res = creating
      ? await fetch("/api/admin/guru", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await fetch(`/api/admin/guru/${selectedId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

    const body = (await res.json()) as {
      entry?: GuruKnowledgeEntry;
      error?: string;
      conflict?: boolean;
    };

    if (res.status === 409 && body.entry) {
      setConflict(body.entry);
      setError(body.error ?? "This entry was updated by someone else.");
      setSaving(false);
      return;
    }
    if (!res.ok || !body.entry) {
      setError(body.error ?? "Could not save knowledge entry.");
      setSaving(false);
      return;
    }

    applyEntry(body.entry);
    const saved = body.entry;
    setEntries((prev) => {
      const without = prev.filter((entry) => entry.id !== saved.id);
      return [saved, ...without];
    });
    setSuccess(
      status === "published"
        ? "Entry published. Only published entries are available for future AI retrieval."
        : status === "archived"
          ? "Entry archived."
          : "Draft saved.",
    );
    setSaving(false);
    await loadEntries();
  };

  const reloadConflict = () => {
    if (!conflict) return;
    applyEntry(conflict);
    setError(null);
    setSuccess("Loaded the latest saved version.");
  };

  return (
    <section className="space-y-6 rounded-[24px] border border-[#e8dcc8] bg-white p-4 shadow-[0_20px_40px_rgba(30,64,175,0.08)] sm:p-6 lg:p-8">
      <PageHeader
        kicker="GURU AI"
        title="Knowledge Base"
        description="AJ Academy knowledge for administrators. Drafts stay private to this editor. Only published entries can be used later for AI retrieval. This module does not read or write BB data."
        actions={
          <Button type="button" className="rounded-xl bg-[#c9a227] text-white hover:bg-[#b8921f]" onClick={startCreate}>
            <Plus className="h-4 w-4" />
            New entry
          </Button>
        }
      />

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem_14rem]">
        <TableSearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search title or content"
          showClear={Boolean(search || statusFilter !== "all" || categoryFilter !== "all")}
          onClear={() => {
            setSearch("");
            setStatusFilter("all");
            setCategoryFilter("all");
          }}
        />
        <select
          aria-label="Filter by status"
          className={selectClass}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "all" | GuruKnowledgeStatus)}
        >
          <option value="all">All statuses</option>
          {GURU_KNOWLEDGE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {GURU_KNOWLEDGE_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by category"
          className={selectClass}
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as "all" | GuruKnowledgeCategory)}
        >
          <option value="all">All categories</option>
          {GURU_KNOWLEDGE_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {GURU_KNOWLEDGE_CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="rounded-xl border border-[#c9e8d4] bg-[#f0faf4] px-3 py-2 text-sm text-[#1f6b45]" role="status">
          {success}
        </p>
      ) : null}
      {conflict ? (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <p>A newer version is saved (revision {conflict.revision}). Reload it before editing again.</p>
          <Button type="button" variant="outline" size="sm" className="rounded-lg border-amber-300" onClick={reloadConflict}>
            Reload latest
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Card className="rounded-2xl border-[#e8dcc8] py-0 shadow-sm">
          <CardHeader className="border-b border-[#e8dcc8] pb-3 pt-4">
            <CardTitle className="text-base text-[#3d3428]">
              Entries {loading ? "" : `(${entries.length})`}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center gap-2 px-4 py-8 text-sm text-[#6b5d4d]">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading knowledge entries…
              </div>
            ) : entries.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[#6b5d4d]">
                No knowledge entries match these filters. Create a draft to get started.
              </p>
            ) : (
              <ul className="divide-y divide-[#efe6d6]">
                {entries.map((entry) => {
                  const active = entry.id === selectedId && !creating;
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => selectEntry(entry)}
                        className={[
                          "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors",
                          active ? "bg-[#fff6de]" : "hover:bg-[#fffdf8]",
                        ].join(" ")}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="font-medium text-[#3d3428]">{entry.title}</span>
                          <Badge variant={statusBadgeVariant(entry.status)}>
                            {GURU_KNOWLEDGE_STATUS_LABELS[entry.status]}
                          </Badge>
                        </span>
                        <span className="text-xs text-[#6b5d4d]">
                          {GURU_KNOWLEDGE_CATEGORY_LABELS[entry.category]} · Revision {entry.revision}
                        </span>
                        <span className="text-xs text-[#8a7a65]">{formatDateTimeIST(entry.updated_at)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[#e8dcc8] py-0 shadow-sm">
          <CardHeader className="border-b border-[#e8dcc8] pb-3 pt-4">
            <CardTitle className="text-base text-[#3d3428]">
              {creating ? "New knowledge entry" : currentEntry ? "Edit knowledge entry" : "Select an entry"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 p-4">
            {!editorOpen ? (
              <p className="py-10 text-center text-sm text-[#6b5d4d]">
                Choose an entry from the list, or create a new draft.
              </p>
            ) : (
              <>
                {dirty ? (
                  <p className="text-xs font-medium text-[#a68b2e]">Unsaved changes</p>
                ) : null}

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[#3d3428]">Title</span>
                  <Input
                    value={form.title}
                    maxLength={GURU_TITLE_MAX}
                    onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="Entry title"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[#3d3428]">Category</span>
                  <select
                    className={selectClass}
                    value={form.category}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, category: e.target.value as GuruKnowledgeCategory }))
                    }
                  >
                    {GURU_KNOWLEDGE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {GURU_KNOWLEDGE_CATEGORY_LABELS[category]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[#3d3428]">Content</span>
                  <textarea
                    value={form.content}
                    maxLength={GURU_CONTENT_MAX}
                    onChange={(e) => setForm((prev) => ({ ...prev, content: e.target.value }))}
                    placeholder="Write the knowledge content for this entry"
                    className="min-h-[220px] w-full rounded-xl border border-[#e8dcc8] bg-white px-3 py-2 text-sm text-[#3d3428] outline-none focus-visible:border-[#c9a227] focus-visible:ring-3 focus-visible:ring-[#c9a227]/25"
                  />
                  <span className="text-xs text-[#8a7a65]">
                    {form.content.length.toLocaleString()} / {GURU_CONTENT_MAX.toLocaleString()}
                  </span>
                </label>

                {currentEntry && !creating ? (
                  <dl className="grid gap-2 rounded-xl border border-[#e8dcc8] bg-[#fffdf8] p-3 text-xs text-[#6b5d4d] sm:grid-cols-2">
                    <div>
                      <dt className="font-medium text-[#3d3428]">Status</dt>
                      <dd>{GURU_KNOWLEDGE_STATUS_LABELS[currentEntry.status]}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-[#3d3428]">Revision</dt>
                      <dd>{currentEntry.revision}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-[#3d3428]">Last editor</dt>
                      <dd>{editorLabel(currentEntry)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-[#3d3428]">Updated</dt>
                      <dd>{formatDateTimeIST(currentEntry.updated_at)}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-[#3d3428]">Created</dt>
                      <dd>{formatDateTimeIST(currentEntry.created_at)}</dd>
                    </div>
                  </dl>
                ) : null}

                {fieldError ? (
                  <p className="text-sm text-red-600" role="alert">
                    {fieldError}
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl border-[#e8dcc8]"
                    disabled={saving}
                    onClick={() => void saveEntry("draft")}
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save draft
                  </Button>
                  <Button
                    type="button"
                    className="rounded-xl bg-[#c9a227] text-white hover:bg-[#b8921f]"
                    disabled={saving}
                    onClick={() => void saveEntry("published")}
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Publish
                  </Button>
                  {!creating ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-xl border-[#e8dcc8]"
                      disabled={saving || currentEntry?.status === "archived"}
                      onClick={() => {
                        if (!window.confirm("Archive this entry? It will no longer be available for future AI retrieval.")) {
                          return;
                        }
                        void saveEntry("archived");
                      }}
                    >
                      Archive
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
