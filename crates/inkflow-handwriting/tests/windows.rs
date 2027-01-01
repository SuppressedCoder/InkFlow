#![cfg(windows)]
//! Needs a Windows with handwriting for English, which `.github/workflows/handwriting.yml` has.

use inkflow_handwriting::{can_read, read, Stroke};

/// Capital letters in a box of 1 by 1, drawn with the strokes a person would use.
fn letter(c: char) -> Vec<Vec<[f32; 2]>> {
    let round = |x: f32, from: f32, to: f32| {
        (0..=24)
            .map(|i| {
                let angle = (from + (to - from) * i as f32 / 24.0).to_radians();
                [x + 0.45 * angle.cos(), 0.5 + 0.5 * angle.sin()]
            })
            .collect::<Vec<_>>()
    };
    match c {
        'H' => vec![
            vec![[0.0, 0.0], [0.0, 1.0]],
            vec![[0.7, 0.0], [0.7, 1.0]],
            vec![[0.0, 0.5], [0.7, 0.5]],
        ],
        'E' => vec![
            vec![[0.6, 0.0], [0.0, 0.0], [0.0, 1.0], [0.6, 1.0]],
            vec![[0.0, 0.5], [0.5, 0.5]],
        ],
        'L' => vec![vec![[0.0, 0.0], [0.0, 1.0], [0.6, 1.0]]],
        'O' => vec![round(0.45, -90.0, -450.0)],
        'C' => vec![round(0.45, -45.0, -315.0)],
        'T' => vec![vec![[0.0, 0.0], [0.8, 0.0]], vec![[0.4, 0.0], [0.4, 1.0]]],
        'A' => vec![
            vec![[0.35, 0.0], [0.0, 1.0]],
            vec![[0.35, 0.0], [0.7, 1.0]],
            vec![[0.15, 0.6], [0.55, 0.6]],
        ],
        'N' => vec![vec![[0.0, 1.0], [0.0, 0.0], [0.7, 1.0], [0.7, 0.0]]],
        '-' => vec![vec![[0.1, 0.5], [0.5, 0.5]]],
        _ => panic!("no strokes for {c}"),
    }
}

/// Writes a line with points as close together as a pen gives them.
fn write(text: &str, x: f32, y: f32) -> Vec<Stroke> {
    const HEIGHT: f32 = 30.0;
    let mut strokes = Vec::new();
    for (i, c) in text.chars().enumerate().filter(|(_, c)| *c != ' ') {
        for corners in letter(c) {
            let mut stroke: Stroke = Vec::new();
            for pair in corners.windows(2) {
                for step in 0..=8 {
                    let k = step as f32 / 8.0;
                    let at = |n: usize| pair[0][n] + (pair[1][n] - pair[0][n]) * k;
                    stroke.push([x + (i as f32 * 0.95 + at(0)) * HEIGHT, y + at(1) * HEIGHT]);
                }
            }
            strokes.push(stroke);
        }
    }
    strokes
}

#[test]
fn windows_reads_lines_in_order() {
    assert!(can_read(), "no handwriting is installed");
    let mut strokes = write("THE CAT", 100.0, 100.0);
    strokes.extend(write("HELLO", 100.0, 180.0));
    let text = read(&strokes).unwrap();
    println!("read: {text:?}");
    assert_eq!(text.to_uppercase().replace('\n', " "), "THE CAT HELLO");
}

#[test]
fn items_of_a_list_keep_their_dashes() {
    let mut strokes = write("- CAT", 100.0, 100.0);
    strokes.extend(write("- HEN", 100.0, 170.0));
    strokes.extend(write("- COLT", 100.0, 240.0));
    let text = read(&strokes).unwrap();
    println!("read: {text:?}");
    assert_eq!(text.to_uppercase(), "- CAT\n- HEN\n- COLT");
}

#[test]
fn nothing_written_is_no_text() {
    assert_eq!(read(&[]).unwrap(), "");
}
