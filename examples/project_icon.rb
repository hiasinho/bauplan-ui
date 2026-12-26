# Load once in a Rails initializer or via bin/bauplan-ui -r examples/project_icon.rb.
# A drawing-set glyph: path data only, on a 24x24 grid, painted in the text color.
BauplanUI.register_icon "section-mark",
  path: "M12 6a7 7 0 1 1 0 14a7 7 0 1 1 0-14z M2 13h20 M8.5 7 12 2l3.5 5"

BauplanUI.compose :section_reference, kind: :content,
  description: "A reference to a section drawing.",
  example: {ui: :section_reference, sheet: "A-301"},
  required: {sheet: :text} do |p|
  {ui: :badge, label: "Section #{p[:sheet]}", icon: "section-mark"}
end
