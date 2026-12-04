package ng.name.bizz.app.util

import android.app.Activity
import android.content.Context
import com.google.android.play.core.review.ReviewManagerFactory

object InAppReviewManager {
    fun launchReview(context: Context, onComplete: () -> Unit = {}) {
        val manager = ReviewManagerFactory.create(context)
        val request = manager.requestReviewFlow()
        request.addOnCompleteListener { task ->
            if (task.isSuccessful) {
                val reviewInfo = task.result
                val activity = context as? Activity
                if (activity != null) {
                    val flow = manager.launchReviewFlow(activity, reviewInfo)
                    flow.addOnCompleteListener { _ -> onComplete() }
                } else {
                    onComplete()
                }
            } else {
                onComplete()
            }
        }
    }
}
