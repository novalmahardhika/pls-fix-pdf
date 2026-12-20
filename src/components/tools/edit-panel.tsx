"use client";

import { useId, useState } from "react";
import {
  BoldIcon,
  CheckIcon,
  DownloadIcon,
  ItalicIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { cn } from "cn";

import {
  ColorField,
  FieldLabel,
  InlineNote,
  PanelSection,
  RangeField,
  SelectField,
} from "@/components/app/controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { BaseNameField, PageCountHint } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import { useEditPage } from "@/hooks/use-edit-page";
import {
  DEFAULT_ADD_FONT_SIZE,
  DEFAULT_COVER_COLOR,
  DEFAULT_TEXT_COLOR,
  EDIT_FONT_FAMILIES,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  clampFontSize,
  isEditFontFamily,
  normalizeEditText,
  unsupportedCharacters,
  type EditStyle,
  type EditableTextLine,
} from "@/lib/edit/pdf-edit";
import { pluralize } from "@/lib/format";
import { editPdf } from "@/lib/pdf/actions";
import {
  useEditStore,
  type EditSelection,
  type PdfTextEdit,
} from "@/lib/stores/edit-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

const DEFAULT_ADD_STYLE: EditStyle = {
  family: "helvetica",
  bold: false,
  italic: false,
  fontSize: DEFAULT_ADD_FONT_SIZE,
  color: DEFAULT_TEXT_COLOR,
  coverColor: null,
};

function sameStyle(left: EditStyle, right: EditStyle): boolean {
  return (
    left.family === right.family &&
    left.bold === right.bold &&
    left.italic === right.italic &&
    left.fontSize === right.fontSize &&
    left.color.toLowerCase() === right.color.toLowerCase() &&
    (left.coverColor?.toLowerCase() ?? null) ===
      (right.coverColor?.toLowerCase() ?? null)
  );
}

function EditTextInput({
  value,
  onChange,
  label = "Text",
  placeholder = "Type the replacement text",
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-8 text-xs"
        autoComplete="off"
        spellCheck={false}
      />
    </div>
  );
}

function UnsupportedWarning({ characters }: { characters: string[] }) {
  return (
    <InlineNote tone="warning">
      Standard PDF fonts can&apos;t render: {characters.join(" ")}. Remove those
      characters.
    </InlineNote>
  );
}

function TextStyleFields({
  style,
  onChange,
  showCover,
  coverSample,
}: {
  style: EditStyle;
  onChange: (style: EditStyle) => void;
  showCover: boolean;
  coverSample?: string;
}) {
  const idPrefix = useId();
  const patch = (next: Partial<EditStyle>) => onChange({ ...style, ...next });
  const toggleClass = (active: boolean) =>
    cn(
      "inline-flex h-7 items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
      active
        ? "border-brand bg-brand-muted text-brand"
        : "border-border bg-background text-muted-foreground hover:text-foreground",
    );

  return (
    <>
      <SelectField
        id={`${idPrefix}-font`}
        label="Font"
        value={style.family}
        onChange={(value) => {
          if (isEditFontFamily(value)) patch({ family: value });
        }}
      >
        {EDIT_FONT_FAMILIES.map((family) => (
          <NativeSelectOption key={family.value} value={family.value}>
            {family.label}
          </NativeSelectOption>
        ))}
      </SelectField>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium">Style</span>
        <div
          role="group"
          aria-label="Font style"
          className="grid grid-cols-2 gap-1.5"
        >
          <button
            type="button"
            aria-pressed={style.bold}
            onClick={() => patch({ bold: !style.bold })}
            className={toggleClass(style.bold)}
          >
            <BoldIcon className="size-3.5" aria-hidden="true" />
            Bold
          </button>
          <button
            type="button"
            aria-pressed={style.italic}
            onClick={() => patch({ italic: !style.italic })}
            className={toggleClass(style.italic)}
          >
            <ItalicIcon className="size-3.5" aria-hidden="true" />
            Italic
          </button>
        </div>
      </div>

      <RangeField
        label="Font size"
        value={style.fontSize}
        min={MIN_FONT_SIZE}
        max={MAX_FONT_SIZE}
        step={0.5}
        format={(value) => `${value} pt`}
        onValueChange={(value) => patch({ fontSize: clampFontSize(value) })}
      />

      <ColorField
        label="Text color"
        value={style.color}
        onChange={(color) => patch({ color })}
      />

      {showCover ? (
        <>
          <ColorField
            label="Cover color"
            value={style.coverColor ?? DEFAULT_COVER_COLOR}
            onChange={(color) => patch({ coverColor: color })}
          />
          {coverSample ? (
            <Button
              variant="outline"
              size="xs"
              className="self-start"
              onClick={() => patch({ coverColor: coverSample })}
            >
              Match page background
            </Button>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function LineEditor({
  pageId,
  line,
}: {
  pageId: string;
  line: EditableTextLine;
}) {
  const applyLineEdit = useEditStore((state) => state.applyLineEdit);
  const clearSelection = useEditStore((state) => state.clearSelection);
  const [text, setText] = useState(line.text);
  const [style, setStyle] = useState<EditStyle>(line.style);

  const normalized = normalizeEditText(text);
  const unsupported = unsupportedCharacters(normalized);
  const deleting = normalized === "";
  const dirty = normalized !== line.text || !sameStyle(style, line.style);

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-xs font-medium">Replace text</p>
        <p
          className="truncate text-[11px] text-muted-foreground"
          title={line.text}
        >
          Original: {line.text}
        </p>
      </div>
      <EditTextInput value={text} onChange={setText} />
      <TextStyleFields
        style={style}
        onChange={setStyle}
        showCover
        coverSample={line.style.coverColor ?? undefined}
      />
      {unsupported.length > 0 ? (
        <UnsupportedWarning characters={unsupported} />
      ) : null}
      {deleting ? (
        <InlineNote>
          Clearing the text covers the original line without adding new text.
        </InlineNote>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="flex-1"
          disabled={unsupported.length > 0 || !dirty}
          onClick={() =>
            applyLineEdit({
              pageId,
              lineId: line.id,
              rect: line.rect,
              originalText: line.text,
              text,
              style,
            })
          }
        >
          <CheckIcon aria-hidden="true" />
          {deleting ? "Delete text" : "Apply text"}
        </Button>
        <Button variant="outline" size="sm" onClick={clearSelection}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ExistingEditEditor({
  edit,
  coverSample,
}: {
  edit: PdfTextEdit;
  coverSample?: string;
}) {
  const updateEdit = useEditStore((state) => state.updateEdit);
  const removeEdit = useEditStore((state) => state.removeEdit);
  const clearSelection = useEditStore((state) => state.clearSelection);

  const normalized = normalizeEditText(edit.text);
  const unsupported = unsupportedCharacters(normalized);
  const empty = normalized === "";

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-xs font-medium">
          {edit.kind === "add" ? "Added text" : "Edited text"}
        </p>
        {edit.kind === "replace" ? (
          <p
            className="truncate text-[11px] text-muted-foreground"
            title={edit.originalText}
          >
            Original: {edit.originalText}
          </p>
        ) : null}
      </div>
      <EditTextInput
        value={edit.text}
        onChange={(value) => updateEdit(edit.id, { text: value })}
      />
      <TextStyleFields
        style={edit.style}
        onChange={(style) => updateEdit(edit.id, { style })}
        showCover={edit.kind === "replace"}
        coverSample={coverSample}
      />
      {unsupported.length > 0 ? (
        <UnsupportedWarning characters={unsupported} />
      ) : null}
      {edit.kind === "replace" && empty ? (
        <InlineNote>
          Clearing the text covers the original line without adding new text.
        </InlineNote>
      ) : null}
      {edit.kind === "add" && empty ? (
        <InlineNote tone="warning">
          Added text can&apos;t be empty. Type something or remove it.
        </InlineNote>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="flex-1 text-destructive hover:text-destructive"
          onClick={() => removeEdit(edit.id)}
        >
          <Trash2Icon aria-hidden="true" />
          Remove edit
        </Button>
        <Button variant="outline" size="sm" onClick={clearSelection}>
          Done
        </Button>
      </div>
    </div>
  );
}

function AddTextEditor({
  pageId,
  x,
  y,
}: {
  pageId: string;
  x: number;
  y: number;
}) {
  const addEdit = useEditStore((state) => state.addEdit);
  const clearSelection = useEditStore((state) => state.clearSelection);
  const [text, setText] = useState("");
  const [style, setStyle] = useState<EditStyle>(DEFAULT_ADD_STYLE);

  const normalized = normalizeEditText(text);
  const unsupported = unsupportedCharacters(normalized);

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-xs font-medium">New text</p>
        <p className="text-[11px] text-muted-foreground">
          Placed where you clicked on the page.
        </p>
      </div>
      <EditTextInput
        value={text}
        onChange={setText}
        placeholder="Type the text to place"
      />
      <TextStyleFields style={style} onChange={setStyle} showCover={false} />
      {unsupported.length > 0 ? (
        <UnsupportedWarning characters={unsupported} />
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          className="flex-1"
          disabled={normalized === "" || unsupported.length > 0}
          onClick={() => addEdit({ pageId, x, y, text, style })}
        >
          <PlusIcon aria-hidden="true" />
          Place text
        </Button>
        <Button variant="outline" size="sm" onClick={clearSelection}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function SelectedEditor({
  selection,
  pageId,
  lines,
  edits,
}: {
  selection: EditSelection | null;
  pageId: string;
  lines: EditableTextLine[];
  edits: PdfTextEdit[];
}) {
  if (!selection || selection.pageId !== pageId) return null;

  if (selection.kind === "line") {
    const line = lines.find((item) => item.id === selection.lineId);
    if (!line) {
      return (
        <InlineNote>
          That text line is no longer available on this page.
        </InlineNote>
      );
    }
    return <LineEditor key={`line:${line.id}`} pageId={pageId} line={line} />;
  }

  if (selection.kind === "edit") {
    const edit = edits.find((item) => item.id === selection.editId);
    if (!edit) return null;
    const sourceLine =
      edit.kind === "replace"
        ? lines.find((item) => item.id === edit.lineId)
        : undefined;
    return (
      <ExistingEditEditor
        key={`edit:${edit.id}`}
        edit={edit}
        coverSample={sourceLine?.style.coverColor ?? undefined}
      />
    );
  }

  return (
    <AddTextEditor
      key={`add:${selection.x.toFixed(2)}:${selection.y.toFixed(2)}`}
      pageId={pageId}
      x={selection.x}
      y={selection.y}
    />
  );
}

function editSummary(edit: PdfTextEdit): string {
  const text = normalizeEditText(edit.text);
  if (edit.kind === "add") return text || "Empty added text";
  if (!text) return `Delete \u201c${edit.originalText}\u201d`;
  return `\u201c${text}\u201d`;
}

export function EditPanel({ close }: { close?: () => void }) {
  const {
    pages,
    currentPage,
    pageIndex,
    viewport,
    lines,
    pageEdits,
    loading,
    error,
    goToPage,
  } = useEditPage();
  const edits = useEditStore((state) => state.edits);
  const selection = useEditStore((state) => state.selection);
  const placing = useEditStore((state) => state.placing);
  const setPlacing = useEditStore((state) => state.setPlacing);
  const clearSelection = useEditStore((state) => state.clearSelection);
  const selectLine = useEditStore((state) => state.selectLine);
  const selectEdit = useEditStore((state) => state.selectEdit);
  const removeEdit = useEditStore((state) => state.removeEdit);
  const processing = useProcessingStore((state) => state.active);
  const [baseName, setBaseName] = useBaseName();

  if (!currentPage) {
    return (
      <InlineNote>
        Open a PDF to replace its text or add new text directly on the page.
      </InlineNote>
    );
  }

  const selectedEdit =
    selection?.kind === "edit"
      ? pageEdits.find((edit) => edit.id === selection.editId)
      : undefined;
  const selectedLineId =
    selection && selection.pageId === currentPage.id
      ? selection.kind === "line"
        ? selection.lineId
        : selectedEdit?.kind === "replace"
          ? selectedEdit.lineId
          : null
      : null;

  const editedLineIds = new Set(
    pageEdits.flatMap((edit) =>
      edit.kind === "replace" ? [edit.lineId] : [],
    ),
  );

  const invalidEdit = edits.some((edit) => {
    const normalized = normalizeEditText(edit.text);
    if (edit.kind === "add" && normalized === "") return true;
    return unsupportedCharacters(normalized).length > 0;
  });

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Edit text"
        description="Pick a highlighted line on the page to replace or remove it, or add new text anywhere on the page."
      >
        <SelectField
          label="Page"
          value={currentPage.id}
          onChange={goToPage}
          hint={`page ${pageIndex + 1}`}
        >
          {pages.map((page, index) => (
            <NativeSelectOption key={page.id} value={page.id}>
              Page {index + 1}
            </NativeSelectOption>
          ))}
        </SelectField>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={placing ? "default" : "outline"}
            size="sm"
            aria-pressed={placing}
            disabled={!viewport || processing}
            onClick={() => setPlacing(!placing)}
          >
            <PlusIcon aria-hidden="true" />
            {placing ? "Cancel placing" : "Add text"}
          </Button>
          {selection ? (
            <Button variant="ghost" size="sm" onClick={clearSelection}>
              Deselect
            </Button>
          ) : null}
        </div>
        {placing ? (
          <InlineNote>
            Click a spot on the page to place the new text. Press Escape to
            cancel.
          </InlineNote>
        ) : null}
      </PanelSection>

      <SelectedEditor
        selection={selection}
        pageId={currentPage.id}
        lines={lines}
        edits={edits}
      />

      <PanelSection
        title={`Text on page ${pageIndex + 1}`}
        description="Select a line to edit its text, font, or color."
      >
        {loading ? (
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
            <Spinner />
            Reading page text.
          </div>
        ) : error ? (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        ) : lines.length === 0 ? (
          <PageCountHint>
            No editable text lines were found on this page. You can still add
            new text.
          </PageCountHint>
        ) : (
          <ul className="flex flex-col gap-1">
            {lines.map((line) => {
              const selected = selectedLineId === line.id;
              const edited = editedLineIds.has(line.id);
              return (
                <li key={line.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    title={line.text}
                    onClick={() => selectLine(currentPage.id, line.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      selected
                        ? "border-brand bg-brand-muted text-foreground"
                        : "border-transparent bg-muted/30 hover:bg-muted/60",
                    )}
                  >
                    <span className="truncate">{line.text}</span>
                    {edited ? (
                      <Badge variant="secondary" className="shrink-0">
                        edited
                      </Badge>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PanelSection>

      <PanelSection
        title="Pending edits"
        description="Nothing changes in your PDF until you apply the edits."
      >
        {edits.length === 0 ? (
          <PageCountHint>
            No edits yet. Select a text line or place new text to get started.
          </PageCountHint>
        ) : (
          <>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{pluralize(edits.length, "pending edit")}</span>
            </div>
            <ul className="flex flex-col gap-1">
              {edits.map((edit) => {
                const pageNumber =
                  pages.findIndex((page) => page.id === edit.pageId) + 1;
                const selected =
                  selection?.kind === "edit" && selection.editId === edit.id;
                const summary = editSummary(edit);
                return (
                  <li key={edit.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-pressed={selected}
                      title={summary}
                      onClick={() => {
                        goToPage(edit.pageId);
                        selectEdit(edit.id);
                      }}
                      className={cn(
                        "flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                        selected
                          ? "border-brand bg-brand-muted text-foreground"
                          : "border-transparent bg-muted/30 hover:bg-muted/60",
                      )}
                    >
                      <span className="truncate">{summary}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        p.{pageNumber} ·{" "}
                        {edit.kind === "add" ? "added" : "replaced"}
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove edit on page ${pageNumber}: ${summary}`}
                      onClick={() => removeEdit(edit.id)}
                    >
                      <Trash2Icon aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} />
        {invalidEdit ? (
          <InlineNote tone="warning">
            Fix the empty or unsupported text before applying edits.
          </InlineNote>
        ) : null}
        <Button
          className="w-full"
          disabled={edits.length === 0 || invalidEdit || processing}
          onClick={() => {
            if (edits.length === 0) return;
            close?.();
            void editPdf({ edits, baseName: baseName.trim() || undefined });
          }}
        >
          <DownloadIcon aria-hidden="true" />
          Apply edits
        </Button>
        <InlineNote>
          Replaced text is covered with a background color and the new text is
          drawn on top. The original characters stay in the PDF&apos;s hidden
          text layer. Standard PDF fonts support Latin characters; unsupported
          characters are flagged.
        </InlineNote>
      </PanelSection>
    </div>
  );
}
