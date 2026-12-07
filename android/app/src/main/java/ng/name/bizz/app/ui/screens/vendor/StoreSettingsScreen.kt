package ng.name.bizz.app.ui.screens.vendor

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardOptions
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.theme.BizzOrange

/**
 * The shop's settings, editable from the phone.
 *
 * Every field here already existed on the server; the app just had no way to
 * reach them, so a vendor whose address was wrong had to open a browser to fix
 * it. That is the sort of gap that never shows up in a test and always shows up
 * in a support message.
 *
 * Empty means remove. The view model sends nulls through the write encoder, so
 * clearing "How you deliver" empties it on the storefront rather than leaving
 * the old promise standing.
 */
@Composable
fun StoreSettingsScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: StoreSettingsViewModel =
        viewModel(factory = viewModelFactory { initializer { StoreSettingsViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        viewModel.events.collect { event -> if (event is VendorFormEvent.Saved) onBack() }
    }

    Column(Modifier.fillMaxSize()) {
        LogoHeader(
            title = "Shop settings",
            actions = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                    TextButton(onClick = viewModel::submit, enabled = state.valid && !state.loading) {
                        Text(if (state.saving) "Saving…" else "Save")
                    }
                }
            },
        )
        when {
            state.loading -> LoadingState()
            else -> Column(
                Modifier
                    .fillMaxSize()
                    .navigationBarsPadding()
                    .imePadding()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Text(
                    "bizz.name.ng/store/${state.slug}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (state.storeStatus == "suspended" || state.appealStatus != null || state.appealError != null) {
                    if (state.storeStatus == "suspended") {
                        Text("Your store is suspended and buyers cannot see it.", color = MaterialTheme.colorScheme.error)
                    }
                    state.appealStatus?.let { status ->
                        Text(when (status) {
                            "open" -> "Store appeal pending review"
                            "upheld" -> "Store appeal decided: suspension upheld"
                            "overturned" -> "Store appeal decided: suspension overturned"
                            else -> "Store appeal status unavailable"
                        }, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                    }
                    TextButton(onClick = viewModel::refreshStoreAppeal, enabled = !state.appealBusy && !state.saving) {
                        Text(if (state.appealBusy) "Contacting appeals…" else "Refresh store appeal status")
                    }
                    if (state.storeStatus == "suspended" && state.appealStatus != "open") {
                        OutlinedTextField(
                            value = state.appealMessage, onValueChange = viewModel::setAppealMessage,
                            label = { Text("Why should your store be restored?") },
                            supportingText = { Text("20–2,000 characters. Only the moderation team sees this.") },
                            modifier = Modifier.fillMaxWidth(), minLines = 2, maxLines = 6,
                        )
                        TextButton(onClick = viewModel::submitStoreAppeal,
                            enabled = !state.appealBusy && !state.saving && state.appealMessage.trim().length >= 20) {
                            Text("Submit store appeal")
                        }
                    }
                    state.appealError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
                OutlinedTextField(
                    value = state.title,
                    onValueChange = viewModel::setTitle,
                    label = { Text("Shop name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = state.description,
                    onValueChange = viewModel::setDescription,
                    label = { Text("About your shop") },
                    minLines = 2,
                    maxLines = 5,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = state.city,
                    onValueChange = viewModel::setCity,
                    label = { Text("City") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = state.whatsapp,
                    onValueChange = viewModel::setWhatsapp,
                    label = { Text("WhatsApp number") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    modifier = Modifier.fillMaxWidth(),
                    supportingText = {
                        Text(
                            if (whatsappIsValid(state.whatsapp)) {
                                "Buyers' chats open this number — a wrong digit sends them to somebody else."
                            } else {
                                "International format, e.g. +2348012345678"
                            },
                        )
                    },
                )
                OutlinedTextField(
                    value = state.deliveryTerms,
                    onValueChange = viewModel::setDeliveryTerms,
                    label = { Text("How you deliver") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                    supportingText = { Text("Shown on your shop page above the chat button.") },
                )
                OutlinedTextField(
                    value = state.weeklyHours, onValueChange = viewModel::setWeeklyHours,
                    label = { Text("Usual opening hours (optional)") },
                    supportingText = { Text("For example: Mon–Fri 09:00–17:00. Clear all three fields to remove your hours.") },
                    modifier = Modifier.fillMaxWidth(), maxLines = 5,
                )
                OutlinedTextField(
                    value = state.hoursZone, onValueChange = viewModel::setHoursZone,
                    label = { Text("Opening hours time zone") }, singleLine = true,
                    supportingText = { Text("Required with hours, for example Africa/Lagos.") },
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = state.hoursExceptions, onValueChange = viewModel::setHoursExceptions,
                    label = { Text("Holiday hours and exceptions (optional)") },
                    supportingText = { Text("Include specific dates and keep them up to date.") },
                    modifier = Modifier.fillMaxWidth(), maxLines = 4,
                )
                OutlinedTextField(
                    value = state.paymentTerms,
                    onValueChange = viewModel::setPaymentTerms,
                    label = { Text("How you accept payment") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                    supportingText = {
                        Text("Buyers are warned never to pay in advance for goods they have not seen.")
                    },
                )
                OutlinedTextField(
                    value = state.kingschatUserId,
                    onValueChange = viewModel::setKingschatUserId,
                    label = { Text("KingsChat user id (optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    supportingText = {
                        Text(
                            if (state.kingschatUserId.isBlank()) {
                                "Get a KingsChat message when a buyer enquires. Find your id in your KingsChat profile — it is not your phone number."
                            } else {
                                "You will get a KingsChat message when a buyer enquires. Leave it empty to turn this off."
                            },
                        )
                    },
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false),
                )

                state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }

                Button(
                    onClick = viewModel::submit,
                    enabled = state.valid,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(50),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = BizzOrange,
                        contentColor = Color.White,
                    ),
                ) {
                    if (state.saving) {
                        CircularProgressIndicator(Modifier.height(20.dp), strokeWidth = 2.dp, color = Color.White)
                    } else {
                        Text("Save settings")
                    }
                }
            }
        }
    }
}
