"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  CheckIcon,
  CrosshairIcon,
  FileSignatureIcon,
  FormInputIcon,
  PenLineIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FieldLabel,
  InlineNote,
  PanelSection,
  RangeField,
  SelectField,
  ToggleField,
} from "@/components/app/controls";
import { BaseNameField, PageCountHint } from "./shared";
import { SignatureDialog } from "./signature-dialog";
import { SignatureStage } from "./signature-stage";
import { useBaseName } from "@/hooks/use-base-name";
import { usePageSize } from "@/hooks/use-page-size";
import { toAppError } from "@/lib/errors";
import { pluralize } from "@/lib/format";
import { fillFormPdf, signPdf } from "@/lib/pdf/actions";
import { getPageFormFields } from "@/lib/pdf/pdfjs";
import {
  SIGNATURE_MAX_WIDTH_RATIO,
  SIGNATURE_MIN_WIDTH_RATIO,
  clampSignatureCenter,
} from "@/lib/pdf/signature-placement";
import type {
  FormField,
  FormValue,
  SignatureAsset,
} from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { useSignaturesStore } from "@/lib/stores/signatures-store";
import { useSigningStore } from "@/lib/stores/signing-store";

const DEFAULT_SIGNATURE_WIDTH_RATIO = 0.28;
const DEFAULT_SIGNATURE_OPACITY = 1;

function initialValue(field: FormField): FormValue {
  if (field.kind === "checkbox") return field.value === "true";
  if (
    field.kind === "radio" ||
    field.kind === "dropdown" ||
    field.kind === "option-list"
  ) {
    return field.value || field.options[0]?.value || "";
  }
  return field.value;
}

function FieldControl({
  field,
  value,
  onChange,
}: {
  field: FormField;
  value: FormValue;
  onChange: (value: FormValue) => void;
}) {
  const fieldId = useId();

  if (field.kind === "checkbox") {
    return (
      <label className="flex items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2">
        <Checkbox
          checked={value === true}
          onCheckedChange={(checked) => onChange(Boolean(checked))}
        />
        <span className="text-xs">{field.name}</span>
      </label>
    );
  }

  if (field.kind === "signature") {
    return (
      <InlineNote>
        {field.name} is a digital signature field. Use the Signature tab to
        stamp an image instead.
      </InlineNote>
    );
  }

  const stringValue = typeof value === "string" ? value : "";

  if (
    (field.kind === "radio" ||
      field.kind === "dropdown" ||
      field.kind === "option-list") &&
    field.options.length > 0
  ) {
    return (
      <SelectField
        id={fieldId}
        label={field.name}
        value={stringValue}
        onChange={onChange}
        hint={field.kind}
      >
        <NativeSelectOption value="">Choose an option…</NativeSelectOption>
        {field.options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </SelectField>
    );
  }

  if (field.multiline) {
    return (
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor={fieldId} hint="long text">
          {field.name}
        </FieldLabel>
        <Textarea
          id={fieldId}
          value={stringValue}
          onChange={(event) => onChange(event.target.value)}
          rows={3}
          className="min-h-16 text-xs"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor={fieldId} hint={field.kind === "text" ? "text" : field.kind}>
        {field.name}
      </FieldLabel>
      <Input
        id={fieldId}
        value={stringValue}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 text-xs"
      />
    </div>
  );
}

function FormTab({ close }: { close?: () => void }) {
  const sources = useDocumentsStore((state) => state.sources);
  const pages = useDocumentsStore((state) => state.pages);
  const activePageId = useDocumentsStore((state) => state.activePageId);
  const flatten = usePreferencesStore((state) => state.flattenForms);
  const setFlatten = usePreferencesStore((state) => state.setFlattenForms);
  const processing = useProcessingStore((state) => state.active);

  const preferredSourceId =
    pages.find((page) => page.id === activePageId)?.sourceId ??
    sources[0]?.id ??
    "";
  const [selectedSourceId, setSourceId] = useState(preferredSourceId);
  const source =
    sources.find((item) => item.id === selectedSourceId) ?? sources[0];
  const [fields, setFields] = useState<FormField[]>([]);
  const [values, setValues] = useState<Record<string, FormValue>>({});
  const [loading, setLoading] = useState(true);
  const [scanError, setScanError] = useState("");
  const [scanVersion, setScanVersion] = useState(0);

  useEffect(() => {
    if (!source) return;
    let active = true;

    const scan = async () => {
      try {
        const currentPages = useDocumentsStore.getState().pages;
        const indices = [
          ...new Set(
            currentPages
              .filter((page) => page.sourceId === source.id)
              .map((page) => page.sourceIndex),
          ),
        ].sort((a, b) => a - b);

        const found: FormField[] = [];
        for (const pageIndex of indices) {
          const pageFields = await getPageFormFields(
            source.id,
            source.bytes,
            pageIndex,
          );
          found.push(...pageFields);
        }

        const deduped = found.filter(
          (field, index) =>
            found.findIndex((item) => item.name === field.name) === index,
        );
        if (!active) return;
        setScanError("");
        setFields(deduped);
        setValues(
          Object.fromEntries(
            deduped.map((field) => [field.name, initialValue(field)]),
          ),
        );
      } catch (error) {
        if (active) {
          setFields([]);
          setScanError(toAppError(error).message);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void scan();
    return () => {
      active = false;
    };
  }, [source, scanVersion]);

  const [baseName, setBaseName] = useBaseName();

  const setValue = (name: string, value: FormValue) =>
    setValues((current) => ({ ...current, [name]: value }));

  const editableFields = fields.filter((field) => field.kind !== "signature");

  return (
    <div className="flex flex-col gap-6">
      {sources.length > 1 ? (
        <SelectField
          label="Document"
          value={source?.id ?? ""}
          onChange={(value) => {
            setLoading(true);
            setSourceId(value);
          }}
        >
          {sources.map((item) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {item.name}
            </NativeSelectOption>
          ))}
        </SelectField>
      ) : null}

      <PanelSection
        title="Form fields"
        description="Values are written into the PDF's AcroForm fields. Signature fields are handled separately."
      >
        {loading ? (
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
            <Spinner />
            Looking for fields…
          </div>
        ) : scanError ? (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {scanError}
          </p>
        ) : fields.length === 0 ? (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed p-3">
            <p className="text-xs text-muted-foreground">
              No fillable fields were found in this document. Use the Signature
              tab if you only need to sign it.
            </p>
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setLoading(true);
                setScanVersion((value) => value + 1);
              }}
            >
              <RefreshCwIcon aria-hidden="true" />
              Rescan
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                {pluralize(editableFields.length, "field")} found
              </span>
              <Badge variant="secondary">{source?.name}</Badge>
            </div>
            <div className="flex flex-col gap-3">
              {fields.map((field) => (
                <FieldControl
                  key={field.name}
                  field={field}
                  value={values[field.name] ?? initialValue(field)}
                  onChange={(value) => setValue(field.name, value)}
                />
              ))}
            </div>
          </>
        )}
      </PanelSection>

      <PanelSection title="Options">
        <ToggleField
          label="Flatten fields after filling"
          description="Bakes values into the page so they display everywhere. Required before reordering pages."
          checked={flatten}
          onCheckedChange={setFlatten}
        />
        <InlineNote>
          Fill &amp; sign works on one source document at a time. With flatten
          on, your current page order and rotations are respected.
        </InlineNote>
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={editableFields.length === 0 || processing}
          onClick={() => {
            if (!source) return;
            close?.();
            void fillFormPdf({
              sourceId: source.id,
              values,
              flatten,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <FormInputIcon aria-hidden="true" />
          Fill form fields
        </Button>
      </PanelSection>
    </div>
  );
}

function SignatureTab({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const sources = useDocumentsStore((state) => state.sources);
  const activePageId = useDocumentsStore((state) => state.activePageId);
  const signatures = useSignaturesStore((state) => state.signatures);
  const removeSignature = useSignaturesStore((state) => state.removeSignature);
  const placements = useSigningStore((state) => state.placements);
  const selectedPlacementId = useSigningStore(
    (state) => state.selectedPlacementId,
  );
  const addPlacement = useSigningStore((state) => state.addPlacement);
  const updatePlacement = useSigningStore((state) => state.updatePlacement);
  const removePlacement = useSigningStore((state) => state.removePlacement);
  const selectPlacement = useSigningStore((state) => state.selectPlacement);
  const processing = useProcessingStore((state) => state.active);
  const [selectedId, setSelectedId] = useState<string>("");
  const [pageId, setPageId] = useState<string>(activePageId ?? "");
  const [baseName, setBaseName] = useBaseName();

  const activeSignatureId = signatures.some(
    (signature) => signature.id === selectedId,
  )
    ? selectedId
    : (signatures[0]?.id ?? "");
  const selected = signatures.find(
    (signature) => signature.id === activeSignatureId,
  );
  const currentPageId = pages.some((page) => page.id === pageId)
    ? pageId
    : pages.some((page) => page.id === activePageId) && activePageId !== null
      ? activePageId
      : (pages[0]?.id ?? "");
  const pageIndex = pages.findIndex((page) => page.id === currentPageId);
  const currentPage = pages.find((page) => page.id === currentPageId);
  const pageSize = usePageSize(currentPage);
  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source.name])),
    [sources],
  );
  const pagePlacements = useMemo(
    () => placements.filter((placement) => placement.pageId === currentPageId),
    [placements, currentPageId],
  );
  const selectedPlacement =
    pagePlacements.find((placement) => placement.id === selectedPlacementId) ??
    null;
  const selectedPlacementSignature =
    signatures.find(
      (signature) => signature.id === selectedPlacement?.signatureId,
    ) ?? null;

  const requests = useMemo(
    () =>
      placements.flatMap((placement) => {
        const signature = signatures.find(
          (item) => item.id === placement.signatureId,
        );
        if (!signature) return [];
        return [
          {
            pageId: placement.pageId,
            signature,
            xRatio: placement.xRatio,
            yRatio: placement.yRatio,
            widthRatio: placement.widthRatio,
            opacity: placement.opacity,
          },
        ];
      }),
    [placements, signatures],
  );

  const placeSignature = (
    signature: SignatureAsset,
    center?: { xRatio: number; yRatio: number },
  ) => {
    if (!currentPage) return;
    const rawX = center?.xRatio ?? 0.5;
    const rawY = center?.yRatio ?? 0.5;
    const clamped = pageSize
      ? clampSignatureCenter({
          xRatio: rawX,
          yRatio: rawY,
          widthRatio: DEFAULT_SIGNATURE_WIDTH_RATIO,
          page: pageSize,
          image: { width: signature.width, height: signature.height },
        })
      : { xRatio: rawX, yRatio: rawY };
    addPlacement({
      pageId: currentPage.id,
      signatureId: signature.id,
      xRatio: clamped.xRatio,
      yRatio: clamped.yRatio,
      widthRatio: DEFAULT_SIGNATURE_WIDTH_RATIO,
      opacity: DEFAULT_SIGNATURE_OPACITY,
    });
  };

  const updateSelectedWidth = (widthRatio: number) => {
    if (!selectedPlacement) return;
    const clamped =
      pageSize && selectedPlacementSignature
        ? clampSignatureCenter({
            xRatio: selectedPlacement.xRatio,
            yRatio: selectedPlacement.yRatio,
            widthRatio,
            page: pageSize,
            image: {
              width: selectedPlacementSignature.width,
              height: selectedPlacementSignature.height,
            },
          })
        : {
            xRatio: selectedPlacement.xRatio,
            yRatio: selectedPlacement.yRatio,
          };
    updatePlacement(selectedPlacement.id, { widthRatio, ...clamped });
  };

  const updateSelectedOpacity = (percent: number) => {
    if (!selectedPlacement) return;
    updatePlacement(selectedPlacement.id, {
      opacity: Math.min(1, Math.max(0.2, percent / 100)),
    });
  };

  const centerSelected = () => {
    if (!selectedPlacement) return;
    const clamped = pageSize && selectedPlacementSignature
      ? clampSignatureCenter({
          xRatio: 0.5,
          yRatio: 0.5,
          widthRatio: selectedPlacement.widthRatio,
          page: pageSize,
          image: {
            width: selectedPlacementSignature.width,
            height: selectedPlacementSignature.height,
          },
        })
      : { xRatio: 0.5, yRatio: 0.5 };
    updatePlacement(selectedPlacement.id, clamped);
  };

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Your signatures"
        description="Session-only. Choose one to place, or draw, type, or upload a new one."
      >
        {signatures.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-5 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-brand-muted text-brand">
              <FileSignatureIcon className="size-4" aria-hidden="true" />
            </span>
            <p className="text-xs text-muted-foreground">
              No signatures yet. Draw, type, or upload one to place it on the
              page.
            </p>
            <SignatureDialog
              onCreated={(signature) => {
                setSelectedId(signature.id);
                placeSignature(signature);
              }}
            />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {signatures.map((signature) => {
                const active = signature.id === activeSignatureId;
                return (
                  <div key={signature.id} className="relative">
                    <button
                      type="button"
                      onClick={() => setSelectedId(signature.id)}
                      aria-pressed={active}
                      className={`block w-full overflow-hidden rounded-lg border bg-white p-1.5 transition-all ${
                        active
                          ? "border-brand ring-2 ring-brand"
                          : "hover:border-brand/40"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={signature.dataUrl}
                        alt={signature.name}
                        className="h-14 w-full object-contain"
                      />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${signature.name}`}
                      onClick={() => removeSignature(signature.id)}
                      className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-background/90 text-muted-foreground shadow-sm outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2Icon className="size-3" aria-hidden="true" />
                    </button>
                    {active ? (
                      <span className="absolute bottom-1 left-1 grid size-4 place-items-center rounded-full bg-brand text-brand-foreground">
                        <CheckIcon className="size-2.5" aria-hidden="true" />
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <SignatureDialog
              onCreated={(signature) => {
                setSelectedId(signature.id);
                placeSignature(signature);
              }}
            />
          </>
        )}
      </PanelSection>

      <PanelSection
        title="Placement"
        description="Choose a page, then drag your signature to the exact spot."
      >
        <SelectField
          label="Page"
          value={currentPageId}
          onChange={(nextPageId) => {
            setPageId(nextPageId);
            const first = placements.find(
              (placement) => placement.pageId === nextPageId,
            );
            selectPlacement(first?.id ?? null);
          }}
          hint={pageIndex >= 0 ? `page ${pageIndex + 1}` : undefined}
        >
          {pages.map((page, index) => (
            <NativeSelectOption key={page.id} value={page.id}>
              {index + 1}. {sourceById.get(page.sourceId) ?? "Document"}
            </NativeSelectOption>
          ))}
        </SelectField>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">
            {pluralize(pagePlacements.length, "signature")} on this page
          </span>
          <Button
            variant="outline"
            size="xs"
            disabled={!selected || !pageSize || processing}
            onClick={() => {
              if (selected) placeSignature(selected);
            }}
          >
            <PlusIcon aria-hidden="true" />
            Add to page
          </Button>
        </div>

        {currentPage ? (
          <SignatureStage
            page={currentPage}
            pageNumber={pageIndex + 1}
            pageSize={pageSize}
            placements={pagePlacements}
            signatures={signatures}
            selectedPlacementId={selectedPlacementId}
            selectedSignature={selected}
            onSelectPlacement={selectPlacement}
            onUpdatePlacement={updatePlacement}
            onRemovePlacement={removePlacement}
            onAddPlacementAt={(center) => {
              if (selected) placeSignature(selected, center);
            }}
          />
        ) : null}

        {selectedPlacement ? (
          <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3">
            <RangeField
              label="Signature width"
              value={selectedPlacement.widthRatio}
              min={SIGNATURE_MIN_WIDTH_RATIO}
              max={SIGNATURE_MAX_WIDTH_RATIO}
              step={0.02}
              format={(value) => `${Math.round(value * 100)}% of page`}
              onValueChange={updateSelectedWidth}
            />
            <RangeField
              label="Opacity"
              value={Math.round(selectedPlacement.opacity * 100)}
              min={20}
              max={100}
              step={5}
              format={(value) => `${value}%`}
              onValueChange={updateSelectedOpacity}
            />
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="xs"
                className="flex-1"
                onClick={centerSelected}
              >
                <CrosshairIcon aria-hidden="true" />
                Center on page
              </Button>
              <Button
                variant="outline"
                size="xs"
                className="flex-1 text-destructive hover:text-destructive"
                onClick={() => removePlacement(selectedPlacement.id)}
              >
                <Trash2Icon aria-hidden="true" />
                Remove
              </Button>
            </div>
          </div>
        ) : (
          <PageCountHint>
            {pagePlacements.length > 0
              ? "Select a signature on the page to resize or adjust it."
              : "Choose a signature above, then click the page or use Add to page."}
          </PageCountHint>
        )}

        <PageCountHint>
          Positions are stored relative to the page, so the preview and export
          stay aligned across rotations and mixed page sizes.
        </PageCountHint>
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={requests.length === 0 || processing}
          onClick={() => {
            if (requests.length === 0) return;
            close?.();
            void signPdf({
              requests,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <PenLineIcon aria-hidden="true" />
          {requests.length === 1
            ? "Place signature"
            : `Place ${requests.length} signatures`}
        </Button>
        <InlineNote>
          This adds a visual signature image. It is not a cryptographic digital
          signature.
        </InlineNote>
      </PanelSection>
    </div>
  );
}

export function FillSignPanel({ close }: { close?: () => void }) {
  const [tab, setTab] = useState("form");

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
      <TabsList className="w-full">
        <TabsTrigger value="form">
          <FormInputIcon aria-hidden="true" />
          Fill form
        </TabsTrigger>
        <TabsTrigger value="sign">
          <PenLineIcon aria-hidden="true" />
          Sign
        </TabsTrigger>
      </TabsList>
      <TabsContent value="form" className="pt-4">
        <FormTab close={close} />
      </TabsContent>
      <TabsContent value="sign" className="pt-4">
        <SignatureTab close={close} />
      </TabsContent>
    </Tabs>
  );
}
