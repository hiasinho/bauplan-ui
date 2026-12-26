# Load once in a Rails initializer or via bin/bauplan-ui -r examples/extension.rb.
BauplanUI.compose :release_card, kind: :group,
  description: "A drawing revision with publication status and actions.",
  example: {ui: :release_card, title: "West studio", state: :draft,
            actions: [{ui: :button, label: "Publish", type: :submit}]},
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
