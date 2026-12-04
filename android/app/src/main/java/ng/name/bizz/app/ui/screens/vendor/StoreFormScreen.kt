package ng.name.bizz.app.ui.screens.vendor

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil.compose.AsyncImage
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ui.components.ChipRow
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.SectionTitle
import ng.name.bizz.app.util.Links

/** Onboarding: open a store — the web's `/dashboard/onboarding` on the phone. */
@Composable
fun StoreFormScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: StoreFormViewModel = viewModel(factory = viewModelFactory { initializer { StoreFormViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current

    LaunchedEffect(Unit) {
        viewModel.events.collect { event -> if (event is VendorFormEvent.Saved) onBack() }
    }

    val logoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        uri?.let(viewModel::addLogo)
    }

    Column(Modifier.fillMaxSize()) {
        LogoHeader(
            title = "Open a store",
            actions = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                    TextButton(onClick = viewModel::submit, enabled = state.valid) {
                        Text(if (state.saving) "Creating…" else "Create")
                    }
                }
            },
        )
        Column(
            Modifier
                .fillMaxSize()
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Your shop on bizz.name.ng", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
            Text(
                "One store per seller for now. Buyers browse it on the web or in the app and reach you on WhatsApp.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    Modifier
                        .size(72.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .clickable(enabled = !state.uploadingLogo) { logoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
                        .background(MaterialTheme.colorScheme.surfaceContainerHigh),
                    contentAlignment = Alignment.Center,
                ) {
                    when {
                        state.logoKey != null -> AsyncImage(model = viewModel.logoUrl(), contentDescription = "Logo", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        state.uploadingLogo -> CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                        else -> Icon(Icons.Default.AddAPhoto, contentDescription = "Add logo", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                Column {
                    Text("Logo", style = MaterialTheme.typography.titleSmall)
                    Text("Square image, JPG or PNG", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            OutlinedTextField(
                value = state.businessName,
                onValueChange = viewModel::setBusinessName,
                label = { Text("Business name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = state.slug,
                onValueChange = viewModel::setSlug,
                label = { Text("Shop address") },
                prefix = { Text("bizz.name.ng/store/") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                isError = state.slugAvailable == false,
                supportingText = { state.slugCheck?.let { Text(it) } },
                trailingIcon = {
                    TextButton(onClick = viewModel::checkSlug, enabled = !state.checkingSlug && state.slug.length >= 3) {
                        Text(if (state.checkingSlug) "…" else "Check")
                    }
                },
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
                placeholder = { Text("+2348012345678") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                isError = state.whatsapp.length > 4 && !whatsappIsValid(state.whatsapp),
                supportingText = { Text("International format — this is where buyer chats go") },
            )
            SectionTitle("Category")
            ChipRow(items = state.categories.map { it.id to it.name }, selected = state.categoryId, onSelect = viewModel::setCategory)
            OutlinedTextField(
                value = state.description,
                onValueChange = viewModel::setDescription,
                label = { Text("What do you sell?") },
                minLines = 2,
                maxLines = 5,
                modifier = Modifier.fillMaxWidth(),
            )

            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = state.rulesAccepted, onCheckedChange = viewModel::setRulesAccepted)
                Text(
                    "I accept the merchant rules",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier
                        .clickable { Links.open(context, "${container.baseUrl}/merchant-rules") }
                        .weight(1f),
                )
                TextButton(onClick = { Links.open(context, "${container.baseUrl}/merchant-rules") }) { Text("Read") }
            }

            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }

            Button(
                onClick = viewModel::submit,
                enabled = state.valid,
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(50),
                colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                    containerColor = ng.name.bizz.app.ui.theme.BizzOrange,
                    contentColor = androidx.compose.ui.graphics.Color.White,
                ),
            ) {
                if (state.saving) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                else Text("Open store — free")
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}
