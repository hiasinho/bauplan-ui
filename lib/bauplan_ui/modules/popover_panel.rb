# frozen_string_literal: true

module BauplanUI
  register :popover_panel, kind: :group,
    required: {id: :id, label: :text, children: BODY.merge(min: 1)}, optional: BASE.except(:id) do |n|
    div(**attrs(n), class: "bpu-float bpu-popover bpu-stack", popover: "auto",
        role: "region", aria_label: n[:label], tabindex: 0) { nodes(n[:children]) }
  end
end
