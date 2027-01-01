package ae.purplebox.savefile

import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException

private class SaveFailedException(message: String, cause: Throwable? = null) :
  CodedException("ERR_SAVE_FILE", message, cause)

/**
 * Copies a file the app holds into the phone's public Downloads folder.
 * From Android 10 this needs no permission. Older phones would need storage
 * access, so there it answers false and the app offers the share sheet.
 */
class SaveFileModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SaveFile")

    AsyncFunction("toDownloads") { fileUri: String, name: String, mimeType: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction false
      val context = appContext.reactContext ?: return@AsyncFunction false
      val source = File(Uri.parse(fileUri).path ?: throw SaveFailedException("The file could not be read"))
      val resolver = context.contentResolver
      val target = resolver.insert(
        MediaStore.Downloads.EXTERNAL_CONTENT_URI,
        ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, name)
          put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
          put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
          // Hidden from other apps until every byte is in.
          put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
      ) ?: throw SaveFailedException("The phone did not accept the file")
      try {
        val out = resolver.openOutputStream(target) ?: throw IOException("Could not write to Downloads")
        out.use { o -> source.inputStream().use { it.copyTo(o) } }
        resolver.update(target, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) {
        resolver.delete(target, null, null)
        throw SaveFailedException(e.message ?: "The file could not be saved", e)
      }
      true
    }
  }
}
