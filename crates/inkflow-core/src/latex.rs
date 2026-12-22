//! Mends LaTeX that Claude returned inside JSON.

/// In JSON, `\f` and `\t` are a form feed and a tab, so `\frac` or `\times` written with one
/// backslash arrives without its first letter. Study material has no use for those characters
/// in front of a letter, so each one is turned back into what was meant.
pub fn mend(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_math = false;
    let mut rest = text.chars();
    while let Some(c) = rest.next() {
        let after = rest.as_str();
        let letter = after.starts_with(|next: char| next.is_ascii_alphabetic());
        match c {
            '\u{8}' if letter => out.push_str("\\b"),
            '\u{c}' if letter => out.push_str("\\f"),
            '\t' if letter => out.push_str("\\t"),
            '\r' if letter => out.push_str("\\r"),
            '\n' if in_math && starts_command(after) => out.push_str("\\n"),
            _ => {
                if c == '$' && !out.ends_with(['$', '\\']) {
                    in_math = !in_math;
                }
                out.push(c);
            }
        }
    }
    out
}

/// Whether a line break here was the start of a command such as `\neq` or `\nabla`.
fn starts_command(after: &str) -> bool {
    let end = after
        .find(|c: char| !c.is_ascii_alphabetic())
        .unwrap_or(after.len());
    matches!(
        &after[..end],
        "abla" | "e" | "eg" | "eq" | "earrow" | "i" | "ot" | "otin" | "u" | "warrow"
    )
}

#[cfg(test)]
mod tests {
    use super::mend;

    #[test]
    fn commands_get_their_first_letter_back() {
        let broken: String = serde_json::from_str(
            r#""$\frac{1}{2} \times \beta \rho \neq \nu$ and\nnew $x$\nlines\t1""#,
        )
        .unwrap();
        assert_eq!(
            mend(&broken),
            "$\\frac{1}{2} \\times \\beta \\rho \\neq \\nu$ and\nnew $x$\nlines\t1"
        );
        let good = "$$\nx = \\frac{a}{b}\n$$ costs $5\nnot 6";
        assert_eq!(mend(good), good);
    }
}
