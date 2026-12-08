import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { redirect, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { Alert, Button, Card, CardContent, Chip, Stack, Typography } from "@mui/material";
import { guardLoader, requireAdminConsole } from "../guards";
import { ApiError } from "~/lib/http";
import { decideAppeal, listAppeals, type AppealStatus } from "~/modules/moderation/appeals";
import { EmptyState } from "~/ui/components/EmptyState";
import { ShieldIcon } from "~/ui/components/icons";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [{ title: "Appeals — console" }];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);
  const statusParam = url.searchParams.get("status");
  const status: AppealStatus | undefined =
    statusParam === "open" || statusParam === "upheld" || statusParam === "overturned"
      ? statusParam
      : undefined;
  return guardLoader(async () => {
    const appeals = await listAppeals(db, { status: status ?? "open", limit: 100 });
    return { appeals, status: status ?? "open", error: url.searchParams.get("error") };
  });
}

/**
 * The other half of the promise the merchant rules make: enforcement writes a
 * trail, and the merchant can contest it. This queue is where the contest is
 * decided — upheld leaves the enforcement standing, overturned republishes the
 * target in the same transaction that writes the decision to the audit log.
 * Both buttons say what they cost before they are pressed, because a decision
 * made by a tired admin at midnight is still a decision about somebody's
 * livelihood.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent !== "uphold" && intent !== "overturn") {
    throw new Response("Not found", { status: 404 });
  }
  const appealId = String(form.get("appealId") ?? "");
  try {
    await guardLoader(async () => {
      await decideAppeal(db, {
        appealId,
        decision: intent === "overturn" ? "overturned" : "upheld",
        actorUserId: user.id,
      });
      return null;
    });
  } catch (err) {
    if (err instanceof ApiError) {
      throw redirect(`/dashboard/appeals?error=${encodeURIComponent(err.message)}`);
    }
    throw err;
  }
  return redirect("/dashboard/appeals");
}

export default function AppealsPage() {
  const { appeals, status, error } = useLoaderData<typeof loader>();

  return (
    <Stack spacing={3}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      <WorkspacePanel eyebrow="Moderation">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Appeals
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Merchants contesting a hiding or a suspension. Overturning republishes the target and
          writes the decision to the audit log in one transaction.
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: "wrap", rowGap: 1 }}>
          {(["open", "upheld", "overturned"] as const).map((s) => (
            <Button
              key={s}
              size="small"
              variant={status === s ? "contained" : "outlined"}
              component="a"
              href={`/dashboard/appeals?status=${s}`}
            >
              {s}
            </Button>
          ))}
        </Stack>
      </WorkspacePanel>

      {appeals.length === 0 ? (
        <EmptyState
          icon={<ShieldIcon className="size-7" />}
          title={`No ${status} appeals`}
          description="When a merchant contests an enforcement, it lands here with the listing, the store and their words."
        />
      ) : (
        appeals.map((a) => (
          <Card key={a.id} variant="outlined">
            <CardContent>
              <Stack spacing={1.5}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                  <Chip size="small" label={a.targetType} variant="outlined" />
                  <Typography sx={{ fontWeight: 700 }}>{a.targetName}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    · {a.storeTitle} · <TimeAgo value={a.createdAt} />
                  </Typography>
                </Stack>
                <Typography
                  variant="body2"
                  sx={{
                    whiteSpace: "pre-line",
                    bgcolor: "action.hover",
                    borderRadius: 2,
                    p: 1.5,
                  }}
                >
                  {a.message}
                </Typography>
                {a.status === "open" ? (
                  <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                    <form method="post">
                      <input type="hidden" name="intent" value="overturn" />
                      <input type="hidden" name="appealId" value={a.id} />
                      <Button type="submit" size="small" variant="contained" color="success">
                        Overturn — republishes{" "}
                        {a.targetType === "product" ? "the listing" : "the store"}
                      </Button>
                    </form>
                    <form method="post">
                      <input type="hidden" name="intent" value="uphold" />
                      <input type="hidden" name="appealId" value={a.id} />
                      <Button type="submit" size="small" variant="outlined" color="error">
                        Uphold — the hiding stays, with this appeal on the trail
                      </Button>
                    </form>
                  </Stack>
                ) : (
                  <Chip
                    size="small"
                    sx={{ alignSelf: "flex-start" }}
                    label={`decided: ${a.status}`}
                  />
                )}
              </Stack>
            </CardContent>
          </Card>
        ))
      )}
    </Stack>
  );
}
