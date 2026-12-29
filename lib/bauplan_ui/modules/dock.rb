# frozen_string_literal: true

module BauplanUI
  register :dock, kind: :group,
    required: {label: :text, main: {slot: %i[layout action control content group media screen], min: 1},
      panel: {slot: %i[layout action control content group media], min: 1}},
    optional: BASE.merge(open: :bool, icon: :icon, panel_data: :attrs) do |n|
    div(**attrs(n), class: "bpu-dock") do
      div(class: "bpu-dock-layout") do
        details(**attrs(data: n[:panel_data]), class: "bpu-dock-panel", open: n.fetch(:open, true)) do
          summary do
            glyph(n[:icon]) if n[:icon]
            span { plain n[:label] }
            glyph("chevron-down")
          end
          div(class: "bpu-dock-body", role: "region", aria_label: n[:label], tabindex: 0) do
            workspace_region(n[:panel])
          end
        end
        workspace_region(n[:main])
      end
    end
  end
end
