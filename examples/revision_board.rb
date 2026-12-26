# Load once in an initializer or with -r. The project owns only the lanes.
# Cards, typography, badges, buttons and dialogs are ordinary BauplanUI nodes.
BauplanUI.register :revision_board, kind: :group,
  description: "Drawing revisions grouped by review stage, in reading order.",
  required: {label: :text, lanes: {list: {record: {title: :text, cards: {slot: [:group], min: 1}}}}},
  optional: BauplanUI::BASE,
  example: {ui: :revision_board, label: "West studio · Drawing review", lanes: [
    {title: "In review", cards: [
      {ui: :card, title: "West elevation", children: [
        {ui: :cluster, children: [{ui: :badge, label: "A–201", tone: :accent}, {ui: :text, role: :muted, text: "Revision C"}]},
        {ui: :text, text: "Confirm the sill height at the reading room."}
      ], footer: [
        {ui: :dialog, title: "Review notes", trigger: {ui: :button, label: "Read notes", variant: :primary},
         children: [{ui: :text, text: ["Measure from the ", {strong: "finished floor"}, " to the new sill."]}]}
      ]}
    ]},
    {title: "Changes requested", cards: [
      {ui: :card, title: "Lantern detail", children: [
        {ui: :badge, label: "D–104", tone: :warning}, {ui: :text, text: "Add the missing flashing dimension."}
      ]}
    ]},
    {title: "Approved", cards: [
      {ui: :card, title: "Ground floor plan", children: [
        {ui: :badge, label: "A–101", tone: :positive}, {ui: :text, text: "Issued to the site team on 9 May."}
      ]}
    ]}
  ]} do |n|
    section(**attrs(n), class: "bpu-revisions", aria_label: n[:label]) do
      n[:lanes].each do |lane|
        section(class: "bpu-revisions-lane", aria_label: lane[:title]) do
          header { plain lane[:title] }
          nodes(lane[:cards])
        end
      end
    end
  end
