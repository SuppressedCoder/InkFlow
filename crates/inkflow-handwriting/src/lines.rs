/// A line of handwriting: its text, and where it starts and ends on the page.
pub struct Line {
    pub text: String,
    pub left: f32,
    pub right: f32,
    /// Whether it is the first line of an item in a list.
    pub item: bool,
}

/// What stands before the first line of a list item, such as "- " or "1. ". Windows leaves it
/// out of the line, and also takes the first letter of a word for one when it stands apart.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn mark<'a>(item: &'a str, first_line: &str) -> &'a str {
    item.find(first_line).map_or("", |at| &item[..at])
}

/// Whether a mark is a bullet or a number, and not the start of a word.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn starts_item(mark: &str) -> bool {
    mark.chars().any(|c| !c.is_alphabetic())
}

/// Joins the lines of one paragraph. A line that goes on to the edge was only broken for
/// lack of room, while one that stops early was meant to end there.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn join(lines: &[Line]) -> String {
    let left = lines.iter().map(|l| l.left).fold(f32::INFINITY, f32::min);
    let right = lines
        .iter()
        .map(|l| l.right)
        .fold(f32::NEG_INFINITY, f32::max);
    let mut text = String::new();
    for (i, line) in lines.iter().enumerate() {
        if let Some(before) = i.checked_sub(1).map(|n| &lines[n]) {
            let full = !line.item && before.right - left >= 0.8 * (right - left);
            text.push(if full { ' ' } else { '\n' });
        }
        text.push_str(line.text.trim());
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, right: f32) -> Line {
        Line {
            text: text.into(),
            left: 10.0,
            right,
            item: false,
        }
    }

    #[test]
    fn items_of_a_list_stay_apart() {
        let mut lines = [line("- cells", 400.0), line("- mitosis", 390.0)];
        assert_eq!(join(&lines), "- cells - mitosis");
        lines[1].item = true;
        assert_eq!(join(&lines), "- cells\n- mitosis");
        assert_eq!(mark("1. cells", "cells"), "1. ");
        assert_eq!(mark("THE CAT", "HE CAT"), "T");
        assert!(starts_item("- ") && !starts_item("T") && !starts_item(""));
    }

    #[test]
    fn only_full_lines_run_on() {
        let lines = [
            line("Cells divide by", 400.0),
            line("mitosis.", 120.0),
            line("Four phases", 390.0),
        ];
        assert_eq!(join(&lines), "Cells divide by mitosis.\nFour phases");
        assert_eq!(join(&[]), "");
    }
}
