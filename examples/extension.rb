# Load once in a Rails initializer or via timbre -r examples/extension.rb.
Timbre.compose :release_card, kind: :group,
  required: {title: :text, state: %w[draft live]},
  required_slots: {actions: [:action]}, slots: {details: %i[content layout]} do |p|
  live = p[:state] == "live"
  {
    ui: :card, title: p[:title],
    children: [
      {ui: :badge, label: live ? "Published" : "Draft", tone: live ? "positive" : "neutral", dot: true},
      *p[:details]
    ],
    footer: p[:actions]
  }
end
