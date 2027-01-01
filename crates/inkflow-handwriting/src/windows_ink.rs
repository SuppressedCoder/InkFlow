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
