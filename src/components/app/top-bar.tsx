"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowDownToLineIcon,
  HistoryIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlusIcon,
  Redo2Icon,
  Settings2Icon,
  Undo2Icon,
} from "lucide-react";
import { toast } from "sonner";

import { LogoMark } from "@/components/brand/logo";
import { ActivitySheet } from "@/components/app/activity-sheet";
import { FilePickButton } from "@/components/app/file-pick-button";
import { ThemeMenuItems, ThemeToggle } from "@/components/app/theme-toggle";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useActiveHistory } from "@/hooks/use-active-history";
import { useFileIntake } from "@/hooks/use-file-intake";
import { pluralize } from "@/lib/format";
import { exportPdf } from "@/lib/pdf/actions";
import { destroyAllPdfDocuments } from "@/lib/pdf/pdfjs";
import { useBackgroundStore } from "@/lib/stores/background-store";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { useScanStore } from "@/lib/stores/scan-store";

function IconAction({
  label,
  onClick,
  disabled,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            onClick={onClick}
            disabled={disabled}
            className={className}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function TopBar() {
  const sources = useDocumentsStore((state) => state.sources);
  const pages = useDocumentsStore((state) => state.pages);
  const { canUndo, canRedo, undo, redo } = useActiveHistory();
  const processing = useProcessingStore((state) => state.active);
  const setInspectorOpen = useEditorStore((state) => state.setInspectorOpen);
  const imageFiles = useIntakeStore((state) => state.files);
  const wordFiles = useIntakeStore((state) => state.wordFiles);
  const pptxFiles = useIntakeStore((state) => state.pptxFiles);
  const scanPages = useScanStore((state) => state.pages.length);
  const { addFiles } = useFileIntake();
  const [activityOpen, setActivityOpen] = useState(false);

  const first = sources[0];
  const extra = sources.length - 1;
  const title =
    first?.name ??
    wordFiles[0]?.name ??
    pptxFiles[0]?.name ??
    imageFiles[0]?.name ??
    (scanPages > 0 ? "Scan session" : "Untitled workspace");
  const subtitle =
    sources.length > 0
      ? `${extra > 0 ? `+${extra} more · ` : ""}${pluralize(pages.length, "page")}`
      : wordFiles.length > 0
        ? `Word queue · ${pluralize(wordFiles.length, "file")}`
        : pptxFiles.length > 0
          ? `PowerPoint queue · ${pluralize(pptxFiles.length, "file")}`
          : imageFiles.length > 0
            ? `Image queue · ${pluralize(imageFiles.length, "image")}`
            : scanPages > 0
              ? `${pluralize(scanPages, "scanned page")}`
              : pluralize(pages.length, "page");

  const closeWorkspace = () => {
    destroyAllPdfDocuments();
    useDocumentsStore.getState().clearWorkspace();
    useIntakeStore.getState().takeFiles();
    useIntakeStore.getState().takeWordFiles();
    useIntakeStore.getState().takePptxFiles();
    useBackgroundStore.getState().reset();
    useScanStore.getState().closeSession();
    useEditorStore.getState().setTool("organize");
    useEditorStore.getState().clearSelection();
    toast.info("Workspace closed", {
      description: "Open files were discarded from this tab.",
    });
  };

  return (
    <header className="flex h-14 shrink-0 items-center gap-1.5 border-b bg-background/90 px-2 backdrop-blur sm:gap-2 sm:px-3">
      <AlertDialog>
        <AlertDialogTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close workspace"
              className="shrink-0"
            />
          }
        >
          <LogoMark className="size-8" />
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close this workspace?</AlertDialogTitle>
            <AlertDialogDescription>
              Open documents, page order, selections, queued images, Word,
              and PowerPoint files will be discarded from this tab. Anything
              you have not exported is lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            <AlertDialogAction onClick={closeWorkspace}>
              Close workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="hidden min-w-0 flex-col leading-tight sm:flex">
        <span className="max-w-52 truncate text-[13px] font-medium" title={title}>
          {title}
        </span>
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          {subtitle}
        </span>
      </div>

      <Badge
        variant="outline"
        className="hidden h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 md:inline-flex dark:text-emerald-300"
      >
        <LockIcon className="size-2.5" aria-hidden="true" />
        Local only
      </Badge>

      <div className="ml-auto flex items-center gap-0.5">
        <IconAction
          label="Undo"
          onClick={undo}
          disabled={!canUndo}
          className="size-9 sm:size-8"
        >
          <Undo2Icon aria-hidden="true" />
        </IconAction>
        <IconAction
          label="Redo"
          onClick={redo}
          disabled={!canRedo}
          className="size-9 sm:size-8"
        >
          <Redo2Icon aria-hidden="true" />
        </IconAction>
        <div className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
        <FilePickButton
          variant="outline"
          size="sm"
          className="size-9 px-0 sm:h-7 sm:w-auto sm:px-2.5"
          accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          multiple
          onFiles={addFiles}
          disabled={processing}
          aria-label="Add PDFs, images, Word, or PowerPoint files"
        >
          <PlusIcon aria-hidden="true" />
          <span className="hidden sm:inline">Add files</span>
        </FilePickButton>
        <div className="hidden items-center sm:flex">
          <ActivitySheet />
          <ThemeToggle />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="size-9 sm:hidden"
                aria-label="More actions"
              />
            }
          >
            <MoreHorizontalIcon aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem onClick={() => setActivityOpen(true)}>
              <HistoryIcon aria-hidden="true" />
              Recent activity
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Theme</DropdownMenuLabel>
              <ThemeMenuItems />
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="ghost"
          size="icon"
          className="size-9 sm:size-8 lg:hidden"
          aria-label="Open tool settings"
          onClick={() => setInspectorOpen(true)}
        >
          <Settings2Icon aria-hidden="true" />
        </Button>
        <Button
          size="sm"
          className="ml-1 h-9 sm:h-7"
          disabled={pages.length === 0 || processing}
          onClick={() => void exportPdf()}
        >
          <ArrowDownToLineIcon aria-hidden="true" />
          <span className="hidden sm:inline">Export</span>
          <span className="sm:hidden">PDF</span>
        </Button>
      </div>
      <ActivitySheet
        open={activityOpen}
        onOpenChange={setActivityOpen}
        hideTrigger
      />
    </header>
  );
}
