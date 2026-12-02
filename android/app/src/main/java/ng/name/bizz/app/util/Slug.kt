package ng.name.bizz.app.util

import java.text.Normalizer

/**
 * Mirrors `src/lib/domain/slug.ts` so a slug suggested on the phone is the one
 * the website would have produced: Unicode-aware, diacritics and apostrophes
 * dropped, anything else folded to single hyphens, max 80 characters.
 */
object Slug {
    private val VALID = Regex("^[a-z0-9]+(?:-[a-z0-9]+)*$")

    fun slugify(input: String): String {
        val slug = Normalizer.normalize(input, Normalizer.Form.NFKD)
            .replace(Regex("[\\u0300-\\u036f]"), "")
            .lowercase()
            .trim()
            .replace(Regex("['’]"), "")
            .replace(Regex("[^a-z0-9]+"), "-")
            .replace(Regex("^-+|-+$"), "")
            .take(80)
            .replace(Regex("-+$"), "")
        return slug
    }

    /** Store slugs are 3–60 chars on the server (`stores/schema.ts`). */
    fun isValidStoreSlug(slug: String): Boolean = slug.length in 3..60 && VALID.matches(slug)
}
