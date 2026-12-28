# Folio's two project components. They own geometry only: the paper with its crop
# marks, and the ledger columns of the line editor. Everything placed in them is
# a built-in node. Loadable without Rails: bauplan-ui -r config/initializers/ui.rb
BauplanUI.register :press_sheet, kind: :group,
  description: "An estimate laid out on paper with crop marks.",
  required: {label: :text, children: {slot: %i[layout action control content group], min: 1}},
  optional: BauplanUI::BASE,
  example: {ui: :press_sheet, label: "Estimate E-2041", children: [
    {ui: :text, role: :title, text: "Autumn programme, 48 pages"},
    {ui: :text, role: :muted, text: "Harbour Light Theatre"}
  ]} do |n|
  section(**attrs(n), class: "bpu-folio-sheet", aria_label: n[:label]) do
    div(class: "bpu-folio-paper") { nodes(n[:children]) }
  end
end

BauplanUI.register :line_ledger, kind: :group,
  description: "Editable estimate items: a wide description beside narrow figures, two-up on phones.",
  required: {label: :text, lines: {list: {record: {
    description: {node: %i[control]}, quantity: {node: %i[control]}, unit_price: {node: %i[control]},
    amount: {node: %i[content]}, remove: {node: %i[action]}
  }}}},
  optional: BauplanUI::BASE,
  example: {ui: :line_ledger, label: "Items", lines: [{
    description: {ui: :textarea, label: "Item 1", hidden_label: true, rows: 2, value: "A2 poster, 170 gsm silk"},
    quantity: {ui: :input, label: "Quantity 1", hidden_label: true, value: "400"},
    unit_price: {ui: :input_group, label: "Unit price 1", hidden_label: true, prefix: "$", value: "1.18"},
    amount: {ui: :text, text: "$472.00"},
    remove: {ui: :button, label: "Remove item 1", icon: "trash", icon_only: true, variant: :ghost}
  }]} do |n|
  # Captions repeat what each control's own label already says.
  captions = {description: "Item", quantity: "Quantity", unit_price: "Unit price", amount: "Amount", remove: nil}
  div(**attrs(n), class: "bpu-folio-ledger", role: "group", aria_label: n[:label]) do
    div(class: "bpu-folio-line bpu-folio-head", aria_hidden: "true") do
      captions.each { |part, caption| span(class: "bpu-folio-#{part.to_s.tr("_", "-")}") { plain caption.to_s } }
    end
    n[:lines].each do |line|
      div(class: "bpu-folio-line") do
        captions.each do |part, caption|
          div(class: "bpu-folio-#{part.to_s.tr("_", "-")}") do
            span(class: "bpu-folio-caption", aria_hidden: "true") { plain caption } if caption
            draw(line[part])
          end
        end
      end
    end
  end
end
