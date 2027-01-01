/// A line of handwriting: its text, and where it starts and ends on the page.
pub struct Line {
    pub text: String,
    pub left: f32,
    pub right: f32,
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
            let full = before.right - left >= 0.8 * (right - left);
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
        }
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
