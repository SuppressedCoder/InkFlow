use windows::core::{Interface, Result};
use windows::Foundation::Point;
use windows::UI::Input::Inking::Analysis::{
    IInkAnalysisNode, InkAnalysisInkBullet, InkAnalysisLine, InkAnalysisNodeKind,
    InkAnalysisStrokeKind, InkAnalyzer,
};
use windows::UI::Input::Inking::{InkPoint, InkRecognizerContainer, InkStrokeBuilder};
use windows_collections::IIterable;
use windows_numerics::Matrix3x2;

use crate::lines::{is_letters, join, mark, Line};
use crate::Stroke;

pub fn can_read() -> Result<bool> {
    Ok(InkRecognizerContainer::new()?.GetRecognizers()?.Size()? > 0)
}

pub fn read(strokes: &[Stroke]) -> Result<String> {
    let analyzer = InkAnalyzer::new()?;
    let builder = InkStrokeBuilder::new()?;
    for stroke in strokes.iter().filter(|s| !s.is_empty()) {
        let points = stroke
            .iter()
            .map(|&[x, y]| InkPoint::CreateInkPoint(Point { X: x, Y: y }, 0.5).map(Some))
            .collect::<Result<Vec<_>>>()?;
        let points: IIterable<InkPoint> = points.into();
        let stroke = builder.CreateStrokeFromInkPoints(&points, Matrix3x2::identity())?;
        analyzer.AddDataForStroke(&stroke)?;
        // Everything was selected as writing, so nothing is to be taken for a drawing.
        analyzer.SetStrokeDataKind(stroke.Id()?, InkAnalysisStrokeKind::Writing)?;
    }
    analyzer.AnalyzeAsync()?.join()?;
    let root = analyzer.AnalysisRoot()?;
    dump(&root.cast()?, 0)?;
    plain(strokes)?;
    let mut paragraphs = Vec::new();
    for paragraph in root.FindNodes(InkAnalysisNodeKind::Paragraph)? {
        let mut lines = Vec::new();
        collect(&paragraph, &mut lines)?;
        paragraphs.push(join(&lines));
    }
    paragraphs.retain(|p| !p.is_empty());
    Ok(paragraphs.join("\n"))
}

/// Lines stand in paragraphs, or in the items of a list in them, after the bullet.
fn collect(node: &IInkAnalysisNode, lines: &mut Vec<Line>) -> Result<()> {
    let mut bullet = String::new();
    for child in node.Children()? {
        match child.Kind()? {
            InkAnalysisNodeKind::InkBullet => {
                bullet = child
                    .cast::<InkAnalysisInkBullet>()?
                    .RecognizedText()?
                    .to_string();
            }
            InkAnalysisNodeKind::Line => {
                let bounds = child.BoundingRect()?;
                let text = child.cast::<InkAnalysisLine>()?.RecognizedText()?;
                let item = !is_letters(&bullet);
                lines.push(Line {
                    text: format!("{}{text}", mark(&bullet)),
                    left: bounds.X,
                    right: bounds.X + bounds.Width,
                    item,
                });
                bullet.clear();
            }
            _ => collect(&child, lines)?,
        }
    }
    Ok(())
}

fn dump(node: &IInkAnalysisNode, depth: usize) -> Result<()> {
    let text = if let Ok(l) = node.cast::<InkAnalysisLine>() {
        l.RecognizedText()?.to_string()
    } else if let Ok(l) = node.cast::<InkAnalysisInkBullet>() {
        l.RecognizedText()?.to_string()
    } else if let Ok(l) = node.cast::<windows::UI::Input::Inking::Analysis::InkAnalysisListItem>() {
        l.RecognizedText()?.to_string()
    } else if let Ok(l) = node.cast::<windows::UI::Input::Inking::Analysis::InkAnalysisParagraph>() {
        l.RecognizedText()?.to_string()
    } else if let Ok(l) = node.cast::<windows::UI::Input::Inking::Analysis::InkAnalysisInkWord>() {
        l.RecognizedText()?.to_string()
    } else {
        String::new()
    };
    let ids: Vec<u32> = node.GetStrokeIds()?.into_iter().collect();
    println!("TREE {}{:?} {text:?} {ids:?} {:?}", "  ".repeat(depth), node.Kind()?, node.BoundingRect()?);
    for c in node.Children()? {
        dump(&c, depth + 1)?;
    }
    Ok(())
}
fn plain(strokes: &[Stroke]) -> Result<()> {
    use windows::UI::Input::Inking::{InkRecognitionTarget, InkStrokeContainer};
    if strokes.is_empty() {
        return Ok(());
    }
    let box_ = InkStrokeContainer::new()?;
    let builder = InkStrokeBuilder::new()?;
    for stroke in strokes {
        let points = stroke.iter().map(|&[x, y]| InkPoint::CreateInkPoint(Point { X: x, Y: y }, 0.5).map(Some)).collect::<Result<Vec<_>>>()?;
        let points: IIterable<InkPoint> = points.into();
        box_.AddStroke(&builder.CreateStrokeFromInkPoints(&points, Matrix3x2::identity())?)?;
    }
    for r in InkRecognizerContainer::new()?.RecognizeAsync(&box_, InkRecognitionTarget::All)?.join()? {
        println!("PLAIN {:?} {:?} {}", r.GetTextCandidates()?.into_iter().take(3).map(|s| s.to_string()).collect::<Vec<_>>(), r.BoundingRect()?, r.GetStrokes()?.Size()?);
    }
    Ok(())
}
