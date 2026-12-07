package ng.name.bizz.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.Row
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ReportInput
import ng.name.bizz.app.data.api.ReportReasons
import ng.name.bizz.app.ui.theme.BizzOrange

/**
 * "Report this listing" — the sheet, not a screen.
 *
 * Why a sheet: the buyer is mid-decision, looking at the thing they want to
 * complain about. Pushing a full page loses the photo they were describing, and
 * a back stack they have to unwind afterwards; a sheet leaves the page under it
 * and evaporates on submit.
 *
 * The reasons are the server's own six, shown in the buyer's words. Sending a
 * free-text-only report would put the triage work back on the moderator who has
 * to read it; sending a reason from a list means the queue can be sorted by
 * kind before anyone opens it, and the note is optional detail rather than the
 * whole message.
 *
 * A repeat report is not an error. The server de-duplicates by target and
 * reason, and telling someone "you already said this" invites them to say it
 * again louder — so the sheet closes on `created: false` exactly as it does on
 * a new report.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReportSheet(
    container: AppContainer,
    targetType: String,
    targetId: String,
    targetName: String,
    onDismiss: () -> Unit,
    onReported: (alreadyReported: Boolean) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    var reason by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Column(
            Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Report “$targetName”", style = MaterialTheme.typography.titleLarge)
            Text(
                "Reports go to a moderator. We do not tell the seller who reported them.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                for ((value, label) in ReportReasons.all) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = reason == value, onClick = { reason = value })
                        Text(label, style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }

            OutlinedTextField(
                value = note,
                onValueChange = { note = it.take(1_000) },
                label = { Text("Anything else? (optional)") },
                minLines = 2,
                maxLines = 5,
                modifier = Modifier.fillMaxWidth(),
            )

            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }

            Button(
                onClick = {
                    val chosen = reason ?: return@Button
                    sending = true
                    error = null
                    scope.launch {
                        try {
                            val result = container.api.report(
                                ReportInput(
                                    targetType = targetType,
                                    targetId = targetId,
                                    reason = chosen,
                                    note = note.trim().ifEmpty { null },
                                ),
                            )
                            onReported(!result.created)
                        } catch (failure: Exception) {
                            error = failure.message ?: "Could not send the report. Try again."
                        } finally {
                            sending = false
                        }
                    }
                },
                // No reason, no report: an empty report is a moderator asking
                // the same question the sheet just failed to ask.
                enabled = reason != null && !sending,
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = BizzOrange,
                    contentColor = Color.White,
                ),
            ) {
                Text(
                    when {
                        sending -> "Sending…"
                        reason == null -> "Pick a reason"
                        else -> "Send report"
                    },
                )
            }
        }
    }
}
