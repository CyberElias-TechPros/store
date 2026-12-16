import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useRef, useState } from "react";
import {
  buildListingDraftPrompt,
  parseListingDraft,
  isPlaceholderListingTitle,
  type ListingDraft,
  type ListingEvidence,
} from "~/modules/seo/listing-draft";
import { composeSkillPrompt } from "~/modules/skills/brief";

import {
  buildLabelResearchPrompt,
  cleanProductLabel,
  PRODUCT_LABEL_LIMIT,
} from "~/modules/seo/label-research";

export function ListingCopyAssist({
  evidence,
  productId,
  onApply,
}: {
  evidence: ListingEvidence;
  productId?: string;
  onApply: (draft: ListingDraft) => void;
}) {
  const [includePhoto, setIncludePhoto] = useState(false);
  const [visualSearch, setVisualSearch] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [draft, setDraft] = useState<ListingDraft | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [labelText, setLabelText] = useState("");
  const [labelReviewed, setLabelReviewed] = useState(false);
  const [readingLabel, setReadingLabel] = useState(false);
  const [labelFeedback, setLabelFeedback] = useState("");
  const ocr = useRef<AbortController | null>(null);
  const labelFile = useRef<HTMLInputElement>(null);
  useEffect(() => () => ocr.current?.abort(), []);
  const reviewedLabel = labelReviewed ? cleanProductLabel(labelText) : "";
  const prompt = open
    ? buildListingDraftPrompt(
        reviewedLabel ? { ...evidence, reviewedLabelText: reviewedLabel } : evidence,
      )
    : "";
  const researchPrompt = reviewedLabel ? buildLabelResearchPrompt(evidence, reviewedLabel) : "";
  const photoPrompt = open
    ? composeSkillPrompt({
        skills: ["product-photo-plan"],
        task: `Plan a phone-photo shoot for this listing: ${evidence.title}. ${
          evidence.description ?? "No description yet."
        }
`,
        evidence: {
          kind: evidence.kind,
          category: evidence.category,
          details: evidence.details,
          photoCount: evidence.photoUrls?.length ?? 0,
        },
      })
    : "";

  async function readLabel(file: File) {
    if (import.meta.env.SSR) return;
    ocr.current?.abort();
    const job = new AbortController();
    ocr.current = job;
    setLabelReviewed(false);
    setLabelFeedback("");
    setReadingLabel(true);
    try {
      const { extractProductLabel } = await import("~/modules/seo/label-ocr.client");
      const text = cleanProductLabel(await extractProductLabel(file, job.signal));
      if (job.signal.aborted) return;
      if (text) setLabelText(text);
      setLabelFeedback(
        text
          ? "Text extracted. Check it against the actual label before including it."
          : "No clear text found. Try a close-up or type the label details.",
      );
    } catch (cause) {
      if (!job.signal.aborted)
        setLabelFeedback(
          cause instanceof Error
            ? cause.message
            : "Could not read the photo. You can paste label text instead.",
        );
    } finally {
      if (!job.signal.aborted) setReadingLabel(false);
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Prompt copied.");
    } catch {
      setMessage("Select and copy the prompt text manually.");
    }
  }

  return (
    <Stack spacing={1.5}>
      <Button
        sx={{ alignSelf: "flex-start" }}
        onClick={() => {
          if (open) {
            ocr.current?.abort();
            setReadingLabel(false);
          }
          setOpen(!open);
        }}
      >
        {open ? "Hide AI copy helper" : "Draft better listing copy with AI"}
      </Button>
      {isPlaceholderListingTitle(evidence.title) && (
        <Typography variant="body2" color="text.secondary">
          Name the actual item and add a detail that distinguishes it from similar listings.
        </Typography>
      )}
      {open && (
        <>
          <Alert severity="info">
            <Typography component="h3" variant="subtitle2" sx={{ fontWeight: "bold" }}>
              Help buyers find the right product
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              A title like “Interior wooden door” tells buyers more than “Door”. Start with the name
              a buyer would search for, then add a detail you can check, such as the size or model.
              Use the photo, label and AI tools below to draft clearer copy so buyers can tell
              whether the item fits their needs before they message you. These tools cannot verify
              your item or guarantee a search ranking.
            </Typography>
          </Alert>
          <Button
            href="https://lens.google/"
            target="_blank"
            rel="noopener noreferrer"
            sx={{ alignSelf: "flex-start" }}
          >
            Find similar photos with Google Lens
          </Button>
          <Typography variant="body2">
            <strong>1. Look up a photo.</strong> Choose a clear product photo in Lens. Use the
            results to learn what similar items are called. Check your own packaging or measurements
            before using a brand, model or size. Bizz does not send a photo when you open Lens.
          </Typography>
          <Typography component="h3" variant="subtitle2">
            Product label and keyword research
          </Typography>
          <Typography variant="body2">
            <strong>2. Check the label.</strong> Use a close-up of the packaging to read English
            text on this device, or paste label text yourself. This photo is not uploaded or added
            to the listing. Remove names, contact details, serial numbers and any errors before
            including the text. On first use, the browser downloads the OCR tools.
          </Typography>
          <Button
            type="button"
            variant="outlined"
            disabled={readingLabel}
            sx={{ alignSelf: "flex-start" }}
            onClick={() => labelFile.current?.click()}
          >
            {readingLabel ? "Reading label…" : "Read label from a photo"}
          </Button>
          <input
            ref={labelFile}
            aria-label="Photo for label reading"
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void readLabel(file);
            }}
          />
          {labelFeedback && (
            <Typography role="status" variant="body2">
              {labelFeedback}
            </Typography>
          )}
          <TextField
            label="Product label text"
            value={labelText}
            disabled={readingLabel}
            onChange={(event) => {
              setLabelText(event.target.value.slice(0, PRODUCT_LABEL_LIMIT));
              setLabelReviewed(false);
            }}
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: PRODUCT_LABEL_LIMIT } }}
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={labelReviewed}
                disabled={readingLabel || !cleanProductLabel(labelText)}
                onChange={(_, checked) => setLabelReviewed(checked)}
              />
            }
            label="I checked the label text. Include it in the copyable prompts."
          />
          {researchPrompt && (
            <>
              <TextField
                label="Copyable similar-item and keyword research prompt"
                value={researchPrompt}
                multiline
                minRows={3}
                maxRows={6}
                fullWidth
                slotProps={{ input: { readOnly: true } }}
              />
              <Button
                sx={{ alignSelf: "flex-start" }}
                onClick={() => void copyText(researchPrompt)}
              >
                Copy research prompt
              </Button>
              <Typography variant="body2">
                Verify comparable links and product claims yourself. Check real search demand
                separately before relying on suggested keywords.
              </Typography>
            </>
          )}
          {reviewedLabel && productId && (
            <Typography variant="body2">
              The hosted draft button still uses saved listing details only. Copy a prompt to use
              the reviewed label text.
            </Typography>
          )}
          {productId && (
            <FormControlLabel
              control={
                <Checkbox
                  checked={includePhoto}
                  onChange={(_, checked) => {
                    setIncludePhoto(checked);
                    if (!checked) setVisualSearch(false);
                  }}
                />
              }
              label="Include the first saved photo with the AI draft"
            />
          )}
          {productId && includePhoto && (
            <FormControlLabel
              control={
                <Checkbox
                  checked={visualSearch}
                  onChange={(_, checked) => setVisualSearch(checked)}
                />
              }
              label="Allow optional visual search using the first photo (similar-item terminology only)"
            />
          )}
          {productId ? (
            <Button
              disabled={generating}
              sx={{ alignSelf: "flex-start" }}
              onClick={async () => {
                if (
                  !window.confirm(
                    includePhoto
                      ? "Send saved listing text and the first photo to Bizz’s AI provider? Only continue if you have permission to share the photo."
                      : "Send saved listing text to Bizz’s AI provider? No photo is sent.",
                  )
                )
                  return;
                setGenerating(true);
                setError("");
                setMessage("");
                setDraft(null);
                try {
                  const result = await fetch(
                    `/api/v1/products/${encodeURIComponent(productId)}/seo-draft`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        includePhotos: includePhoto,
                        includeVisualSearch: visualSearch,
                      }),
                    },
                  );
                  const body = (await result.json()) as {
                    success?: boolean;
                    data?: { draft?: unknown };
                    error?: { message?: string };
                  };
                  if (!result.ok || !body.success)
                    throw new Error(body.error?.message ?? "Couldn't generate a draft.");
                  setDraft(parseListingDraft(JSON.stringify(body.data?.draft ?? null)));
                } catch (error) {
                  setError(error instanceof Error ? error.message : "Couldn't generate a draft.");
                } finally {
                  setGenerating(false);
                }
              }}
            >
              {generating
                ? "Drafting…"
                : includePhoto
                  ? "Generate draft with photo"
                  : "Generate text-only draft"}
            </Button>
          ) : (
            <Typography variant="body2">
              Save a draft first to generate copy with Bizz’s provider.
            </Typography>
          )}
          <TextField
            label="Copyable AI prompt"
            value={prompt}
            slotProps={{ input: { readOnly: true } }}
            multiline
            minRows={3}
            maxRows={7}
            fullWidth
          />
          <Typography variant="body2">
            <strong>3. Draft and review.</strong> Copy the prompt into an AI assistant, attach
            photos only if you have permission, and paste its reply below. Check the preview against
            the actual item. Applying the draft only fills this form; save or publish when it is
            ready.
          </Typography>
          <Button sx={{ alignSelf: "flex-start" }} onClick={() => void copyText(prompt)}>
            Copy prompt
          </Button>
          {photoPrompt ? (
            <Stack spacing={1} sx={{ mt: 0.5 }}>
              <Typography variant="body2">
                <strong>Plan my photos.</strong> A shot-by-shot plan for this item — a locked style,
                one role per photo, and phone-camera tips. Copy it into an AI assistant for the
                storyboard, then add any captions yourself in Canva or similar; never let a tool
                bake unverified claims into the pixels.
              </Typography>
              <TextField
                label="Copyable photo-plan prompt"
                value={photoPrompt}
                slotProps={{ input: { readOnly: true } }}
                multiline
                minRows={3}
                maxRows={7}
                fullWidth
              />
              <Button sx={{ alignSelf: "flex-start" }} onClick={() => void copyText(photoPrompt)}>
                Copy photo-plan prompt
              </Button>
            </Stack>
          ) : null}
          <TextField
            label="Paste the AI draft JSON"
            value={pasted}
            onChange={(event) => {
              setPasted(event.target.value);
              setDraft(null);
              setError("");
              setMessage("");
            }}
            multiline
            minRows={2}
            maxRows={6}
            fullWidth
          />
          <Button
            sx={{ alignSelf: "flex-start" }}
            disabled={!pasted.trim()}
            onClick={() => {
              setError("");
              setMessage("");
              try {
                setDraft(parseListingDraft(pasted));
              } catch (error) {
                setError(error instanceof Error ? error.message : "Invalid draft.");
              }
            }}
          >
            Preview draft
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
          {message && (
            <Typography variant="body2" role="status">
              {message}
            </Typography>
          )}
          {draft && (
            <Stack spacing={1}>
              <Typography variant="subtitle2">Check every claim against the actual item</Typography>
              {draft.title && (
                <Typography variant="body2">
                  <strong>Title:</strong> {draft.title}
                </Typography>
              )}
              {draft.description && (
                <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                  {draft.description}
                </Typography>
              )}
              {draft.questions.length > 0 && (
                <Alert severity="info">
                  Confirm with the seller:
                  <ul>
                    {draft.questions.map((question, i) => (
                      <li key={i}>{question}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              {draft.title || draft.description ? (
                <Button
                  variant="outlined"
                  sx={{ alignSelf: "flex-start" }}
                  onClick={() => {
                    onApply(draft);
                    setDraft(null);
                    setPasted("");
                    setMessage(
                      "Draft copied to the form. Review it again before saving or publishing.",
                    );
                  }}
                >
                  Use reviewed copy in form
                </Button>
              ) : (
                <Typography variant="body2">
                  No copy to apply yet. Add confirmed details and try again.
                </Typography>
              )}
            </Stack>
          )}
        </>
      )}
    </Stack>
  );
}
