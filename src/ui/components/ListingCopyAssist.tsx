import { Alert, Button, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import {
  buildListingDraftPrompt,
  parseListingDraft,
  isPlaceholderListingTitle,
  type ListingDraft,
  type ListingEvidence,
} from "~/modules/seo/listing-draft";

export function ListingCopyAssist({
  evidence,
  onApply,
}: {
  evidence: ListingEvidence;
  onApply: (draft: ListingDraft) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [draft, setDraft] = useState<ListingDraft | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const prompt = open ? buildListingDraftPrompt(evidence) : "";

  return (
    <Stack spacing={1.5}>
      <Button sx={{ alignSelf: "flex-start" }} onClick={() => setOpen(!open)}>
        {open ? "Hide AI copy helper" : "Draft better listing copy with AI"}
      </Button>
      {isPlaceholderListingTitle(evidence.title) && (
        <Typography variant="body2" color="text.secondary">
          Name the actual item and add a detail that distinguishes it from similar listings.
        </Typography>
      )}
      {open && (
        <>
          <Typography variant="body2">
            Copy the prompt into an AI assistant of your choice. Attach your product photos if you
            want it to describe what it can see. Share only details and photos you have permission
            to send. Bizz does not send anything automatically.
          </Typography>
          <TextField
            label="Copyable AI prompt"
            value={prompt}
            slotProps={{ input: { readOnly: true } }}
            multiline
            minRows={3}
            maxRows={7}
            fullWidth
          />
          <Button
            sx={{ alignSelf: "flex-start" }}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(prompt);
                setMessage("Prompt copied.");
              } catch {
                setMessage("Select and copy the prompt text manually.");
              }
            }}
          >
            Copy prompt
          </Button>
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
