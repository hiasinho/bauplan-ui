# frozen_string_literal: true
module BauplanUI
  ACTIONS = {slot: %i[action control]}.freeze
  BODY = {slot: %i[layout action control content group]}.freeze

  class View
    def panel_head(n)
      return unless n[:title] || n[:description] || n[:actions]
      div(class: "bpu-panel-head") do
        div do
          h2 { plain n[:title] } if n[:title]
          p { inline_text(n[:description]) } if n[:description]
        end
        div(class: "bpu-cluster", data_gap: "sm") { nodes(n[:actions]) } if n[:actions]
      end
    end
    def panel_footer(n)
      footer(class: "bpu-panel-foot", data_justify: n[:footer_align]) { nodes(n[:footer]) } if n[:footer]
    end
  end

  register :card, kind: :group, required: {children: BODY}, optional: BASE.merge(INTERACTION).merge(label: :text,
    title: :text, description: :inline, actions: ACTIONS, footer: ACTIONS, footer_align: %w[start center end between],
    media: {node: [:media]}) do |n|
    BauplanUI.fail_at("card.label", "provide title or label for an interactive card") if BauplanUI.bound?(n) && !n[:title] && !n[:label]
    section(**attrs(n.except(:disabled)), class: "bpu-panel", data_bpu_surface: BauplanUI.bound?(n)) do
      surface_action(n, n[:label] || n[:title])
      draw(n[:media]) if n[:media]
      panel_head(n)
      nodes(n[:children])
      panel_footer(n)
    end
  end

  register :toolbar, kind: :group, required: {title: :text, actions: ACTIONS}, optional: BASE.merge(description: :text) do |n|
    div(**attrs(n), class: "bpu-toolbar") { panel_head(n) }
  end

  register :person, kind: :content, required: {label: :text}, optional: BASE.merge(INTERACTION).merge(
    src: :src, detail: :text, actions: ACTIONS, tone: TONES) do |n|
    div(**attrs(n.except(:disabled)), class: "bpu-person", data_bpu_surface: BauplanUI.bound?(n)) do
      surface_action(n, n[:label])
      draw_avatar(n.slice(:src, :label, :tone))
      div do
        strong { plain n[:label] }
        small { plain n[:detail] } if n[:detail]
      end
      nodes(n[:actions]) if n[:actions]
    end
  end

  register :settings, kind: :screen, required: {title: :text, groups: {slot: [:group]}},
    optional: BASE.merge(description: :text, actions: ACTIONS) do |n|
    section(**attrs(n), class: "bpu-screen bpu-settings") do
      panel_head(n)
      nodes(n[:groups])
    end
  end

  register :index, kind: :screen, required: {title: :text, headers: :labels},
    optional: BASE.merge(description: :text, actions: ACTIONS, footer: ACTIONS,
      state: %w[ready loading empty error], message: :text,
      rows: {list: {row: {node: %i[content action layout control]}}}),
    rules: [{columns: :rows}, {when: {state: "ready"}, require: :rows}, {when: {state: "error"}, require: :message}] do |n|
    state = n.fetch(:state, n[:rows] ? "ready" : "empty")
    section(**attrs(n), class: "bpu-panel bpu-index", data_state: state) do
      panel_head(n)
      if state == "ready"
        div(class: "bpu-scroll", role: "region", tabindex: 0, aria_label: n[:title]) do
          table do
            thead { tr { n[:headers].each { |name| th(scope: "col") { plain name } } } }
            tbody do
              n[:rows].each do |row|
                table_row(row) do |cells, action|
                  cells.each_with_index do |item, i|
                    td do
                      surface_action(action, action[:label]) if action && i.zero?
                      draw(item)
                    end
                  end
                end
              end
            end
          end
        end
      else
        div(class: "bpu-state", role: state == "error" ? "alert" : "status") do
          state == "loading" ? span(class: "bpu-spinner", aria_hidden: "true") : glyph(state == "error" ? "circle-x" : "folder")
          plain n.fetch(:message) { state == "loading" ? ui_t("index.loading") : ui_t("index.empty") }
        end
      end
      panel_footer(n)
    end
  end

  register :dialog, kind: :action, required: {title: :text, children: BODY},
    optional: BASE.merge(trigger: {node: [:action]}, open: :bool, description: :text, footer: ACTIONS, dialog_data: :attrs),
    rules: [{opener: :trigger}, {any: %i[trigger open]}] do |n|
    key = next_id
    close = {ui: "button", icon: "x", label: ui_t("dialog.close"), variant: "ghost", icon_only: true, close: true, commandfor: key, command: "close"}
    div(**attrs(n), class: "bpu-dialog") do
      draw(n[:trigger].merge(commandfor: key, command: "show-modal")) if n[:trigger]
      # A bare open attribute is the no-script fallback. The overlays script promotes it to a modal.
      dialog(**attrs(data: n[:dialog_data]), id: key, class: "bpu-panel", open: n[:open],
             aria_labelledby: part_id(key, "title"),
             aria_describedby: n[:description] && part_id(key, "description")) do
        div(class: "bpu-panel-head") do
          div do
            h2(id: part_id(key, "title")) { plain n[:title] }
            p(id: part_id(key, "description")) { plain n[:description] } if n[:description]
          end
          div(class: "bpu-cluster", data_gap: "sm") { draw(close) }
        end
        nodes(n[:children])
        panel_footer(n.merge(footer: n[:footer]&.map { |item| item[:close] ? item.merge(commandfor: key, command: "close") : item }))
      end
    end
  end

  register :segments, kind: :control, required: {label: :text, name: :text, options: :choices, value: :string},
    optional: BASE.merge(hidden_label: :bool, disabled: :bool), rules: [{choice: :value}] do |n|
    fieldset(**attrs(n.except(:name)), class: "bpu-segments") do
      legend(class: n[:hidden_label] ? "bpu-sr" : nil) { plain n[:label] }
      div do
        n[:options].each do |key, value|
          label do
            input(class: "bpu-sr", type: "radio", value: key, name: n[:name], checked: key == n[:value])
            span { plain value }
          end
        end
      end
    end
  end

  register :metric, kind: :group, required: {title: :text, value: :text, points: {list: :number}, labels: :labels},
    optional: BASE.merge(delta: :text, direction: %w[up down], actions: ACTIONS) do |n|
    section(**attrs(n), class: "bpu-panel bpu-metric") do
      panel_head(n)
      div(class: "bpu-cluster", data_gap: "sm") do
        draw_text(text: n[:value], role: "number")
        if n[:delta]
          up = n[:direction] != "down"
          draw_badge(label: n[:delta], tone: up ? "positive" : "danger", icon: up ? "trending-up" : "trending-down")
        end
      end
      data = n[:points]
      low, high = data.minmax
      points = data.each_with_index.map { |v,i| [(320.0 * i / [data.size-1,1].max).round(2), high == low ? 52 : (92 - 82.0*(v-low)/(high-low)).round(2)] }
      path = "M#{points.first.join(' ')}"
      points.each_cons(2) do |(x,y),(xx,yy)|
        dx = ((xx - x)*0.4).round(2)
        path << " C#{(x+dx).round(2)} #{y} #{(xx-dx).round(2)} #{yy} #{xx} #{yy}"
      end
      fill_id = next_id
      svg(class: "bpu-chart", viewBox: "0 0 320 106", preserveAspectRatio: "none", role: "img", aria_label: "#{n[:title]}: #{data.join(', ')}") do |s|
        s.defs do
          s.linearGradient(id: fill_id, x1: 0, x2: 0, y1: 0, y2: 1) do
            s.stop(offset: "0%", stop_color: "currentColor", stop_opacity: ".24")
            s.stop(offset: "100%", stop_color: "currentColor", stop_opacity: "0")
          end
        end
        [11,53,95].each { |y| s.line(x1:0, x2:320, y1:y, y2:y, stroke: "var(--line)", stroke_dasharray: "3 4") }
        s.path(d: "#{path} L320 106 H0Z", fill: "url(##{fill_id})")
        s.path(d: path, fill: "none", stroke: "currentColor", stroke_width: 2.5, stroke_linecap: "round", vector_effect: "non-scaling-stroke")
        s.circle(cx:points.last[0], cy:points.last[1], r:4, fill: "currentColor", stroke: "var(--paper)", stroke_width: 2)
      end
      div(class: "bpu-axis") { n[:labels].each { |l| span { plain l } } }
    end
  end
end
