# frozen_string_literal: true
module BauplanUI
  BASE = {id: :id, data: :attrs, aria: :attrs}.freeze
  CONTROL = BASE.merge(name: :text, disabled: :bool).freeze
  TONES = %w[neutral accent positive warning danger].freeze
  BADGE_FACE = {data_hooks: :badge, record: {label: :text}, optional: {tone: TONES, icon: :icon, dot: :bool, data: :attrs}}.freeze
  GAP = %w[none xs sm md lg xl].freeze

  # WCAG 2.5.3: speech input activates a control by its visible words, so a longer
  # accessible name must still contain them. Case and spacing do not matter.
  def self.label_in_name?(label, name)
    label, name = [label, name].map { |text| text.split(/[[:space:]]+/).reject(&:empty?).join(" ").downcase(:fold) }
    name.include?(label)
  end

  register :button, kind: :action, required: {label: :text},
    optional: CONTROL.merge(INTERACTION).merge(accessible_label: :text, described_by: :id,
      variant: %w[primary solid outline ghost danger], size: %w[sm md lg],
      icon: :icon, icon_only: :bool, trailing: :icon, detail: :text, badge: BADGE_FACE,
      popover_target: :id, popover_action: %w[toggle show hide], loading: :bool, type: %w[button submit reset],
      value: :string, form: :id, formaction: :href, formnovalidate: :bool, full: :bool, close: :bool, pressed: :bool),
    rules: [{when: {icon_only: true}, require: :icon, exclude: %i[trailing detail accessible_label]},
            {when: {close: true, type: "submit"}, exclude: :close}, {when: {close: true, type: "reset"}, exclude: :close}] do |n|
    if n.key?(:formnovalidate) && n[:type] != "submit"
      BauplanUI.fail_at("button.formnovalidate", "requires type submit")
    end
    if n[:popover_action] && !n[:popover_target]
      BauplanUI.fail_at("button.popover_action", "requires popover_target")
    end
    if n[:popover_target] && (n.fetch(:type, "button") != "button" || n[:close] || n.keys.intersect?(%i[href action pressed form name value]))
      BauplanUI.fail_at("button.popover_target", "use type button without href, action, pressed, close or form attributes")
    end
    if (name = n[:accessible_label])
      [n[:label], n[:detail], n.dig(:badge, :label)].compact.each do |label|
        next if BauplanUI.label_in_name?(label, name)
        BauplanUI.fail_at("button.accessible_label", "must contain the visible label #{label.inspect}")
      end
    end
    # A surrounding tooltip describes its trigger too; keep both references.
    described = [n[:described_by], n.dig(:aria, "describedby")].compact.uniq.join(" ")
    target = n[:popover_target] unless n[:disabled] || n[:loading]
    action_tag(n, **attrs(n), commandfor: n[:commandfor], command: n[:command], value: n[:value],
      popovertarget: target, popovertargetaction: target && n[:popover_action],
      form: n[:form], formaction: n[:formaction], formnovalidate: n[:formnovalidate],
      aria_label: n[:accessible_label], aria_describedby: described.empty? ? nil : described,
      class: "bpu-btn", data_variant: n.fetch(:variant, "outline"), data_size: n.fetch(:size, "md"),
      data_square: n[:icon_only] && !n[:badge], data_full: n[:full],
      data_bpu_close: n[:close], aria_pressed: n[:pressed]&.to_s,
      aria_busy: n[:loading] ? "true" : nil, title: n[:icon_only] ? n[:label] : nil) do
      span(class: "bpu-btn-body") do
        glyph(n[:icon]) if n[:icon]
        label_class = "bpu-sr" if n[:icon_only]
        if n[:badge] || n[:detail]
          span(class: "bpu-btn-face") do
            span(class: label_class) do
              plain n[:label]
              span(class: "bpu-btn-detail") { plain n[:detail] } if n[:detail]
            end
            draw_badge(n[:badge]) if n[:badge]
          end
        else
          span(class: label_class) { plain n[:label] }
        end
        glyph(n[:trailing]) if n[:trailing]
      end
      span(class: "bpu-spinner") if n[:loading]
    end
  end

  register :link, kind: :action, required: {label: :text},
    optional: BASE.merge(INTERACTION).merge(icon: :icon, trailing: :icon, current: :bool) do |n|
    BauplanUI.fail_at("link.href", "provide href or action") unless BauplanUI.bound?(n)
    action_tag(n, **attrs(n), class: "bpu-link", aria_current: n[:current] ? "page" : nil) do
      glyph(n[:icon]) if n[:icon]
      plain n[:label]
      glyph(n[:trailing]) if n[:trailing]
    end
  end

  register :badge, kind: :content, required: {label: :text},
    optional: BASE.merge(tone: TONES, icon: :icon, dot: :bool) do |n|
    span(**attrs(n), class: "bpu-badge", data_tone: n.fetch(:tone, "neutral")) do
      span(class: "bpu-dot") if n[:dot]
      glyph(n[:icon]) if n[:icon]
      plain n[:label]
    end
  end

  register :avatar, kind: :content, required: {label: :text},
    optional: BASE.merge(src: :src, size: %w[sm md lg], tone: TONES) do |n|
    span(**attrs(n), class: "bpu-avatar", role: "img", aria_label: n[:label],
         data_size: n.fetch(:size, "md"), data_tone: n.fetch(:tone, "neutral")) do
      plain n[:label].split.take(2).map(&:chr).join.upcase
      img(src: n[:src], alt: "") if n[:src]
    end
  end

  %i[field select].each do |kind|
    req = {label: :text}
    req[:options] = :choices if kind == :select
    extra = kind == :field ? {type: %w[text search email password number url tel], placeholder: :string, autocomplete: :text, icon: :icon} : {}
    register kind, kind: :control, required: req, optional: CONTROL.merge(extra).merge(
      value: :string, hint: :inline, error: :text, required: :bool, hidden_label: :bool),
      rules: kind == :select ? [{choice: :value}] : [] do |n|
      key = n.fetch(:id) { next_id }
      hint = n[:error] || n[:hint]
      base = attrs(n).merge(id: key, required: n[:required], aria_invalid: n[:error] ? "true" : nil,
                            aria_describedby: hint ? part_id(key, "help") : nil)
      div(class: "bpu-field") do
        label(for: key, class: n[:hidden_label] ? "bpu-sr" : nil) { plain n[:label] }
        div(class: "bpu-input") do
          if kind == :select
            select(**base) do
              n[:options].each { |k, v| option(value: k, selected: n[:value] == k) { plain v } }
            end
            glyph("chevron-down")
          else
            glyph(n[:icon]) if n[:icon]
            input(**base, type: n.fetch(:type, "text"), placeholder: n[:placeholder], autocomplete: n[:autocomplete], value: n[:value])
          end
        end
        if hint
          span(id: part_id(key, "help"), data_error: !!n[:error]) { inline_text(hint) }
        end
      end
    end
  end

  %i[switch checkbox].each do |kind|
    register kind, kind: :control, required: {label: :text},
      optional: CONTROL.merge(checked: :bool, hint: :inline, error: :text, value: :string, required: :bool, unchecked: :string, include_hidden: :bool) do |n|
      key = n[:id] || ((n[:hint] || n[:error]) ? next_id : nil)
      described = [(n[:hint] && part_id(key, "hint")), (n[:error] && part_id(key, "error"))].compact
      # A link must be independently focusable and must not toggle the choice.
      linked_hint = BauplanUI.inline_link?(n[:hint])
      choice = lambda do
        if n[:name] && n.fetch(:include_hidden, !n[:name].end_with?('[]'))
          input(type: "hidden", name: n[:name], value: n.fetch(:unchecked, "0"), disabled: n[:disabled], autocomplete: "off")
        end
        label(class: "bpu-choice", data_kind: kind.to_s) do
          input(**attrs(n).merge(id: key), type: "checkbox", checked: n[:checked], value: n.fetch(:value, '1'),
                required: n[:required], aria_invalid: n[:error] ? "true" : nil,
                aria_describedby: described.empty? ? nil : described.join(" "),
                role: kind == :switch ? "switch" : nil)
          span(class: "bpu-indicator") { glyph("check") if kind == :checkbox }
          span do
            plain n[:label]
            span(class: "bpu-form-req", aria_hidden: "true") { plain "*" } if n[:required]
            small(id: part_id(key, "hint")) { inline_text(n[:hint]) } if n[:hint] && !linked_hint
          end
        end
        # A focusable (but not tabbable) hint keeps WebKit from retargeting a
        # tap on its plain text to the nearest label and toggling the choice.
        small(id: part_id(key, "hint"), class: "bpu-form-help", tabindex: -1) { inline_text(n[:hint]) } if linked_hint
        span(id: part_id(key, "error"), class: "bpu-form-help", data_error: true) { plain n[:error] } if n[:error]
      end
      if n[:error] || linked_hint
        div(class: "bpu-choice-field", data_kind: kind.to_s) { choice.call }
      else
        choice.call
      end
    end
  end

  register :text, kind: :content, required: {text: :inline}, optional: BASE.merge(
    role: %w[title heading body muted caption number], hidden: :bool) do |n|
    role = n.fetch(:role, "body")
    tag({"title" => :h2, "heading" => :h3}.fetch(role, :p), **attrs(n), class: "bpu-text", data_role: role,
        hidden: n[:hidden]) { inline_text(n[:text]) }
  end

  MEASURES = %w[prose form wide full].freeze
  %i[stack cluster split grid].each do |kind|
    register kind, kind: :layout, required: {children: :children}, optional: BASE.merge(
      gap: GAP, align: %w[start center end stretch], justify: %w[start center end between],
      width: MEASURES, padding: GAP, indent: GAP, label: :text, hidden: :bool,
      **(kind == :grid ? {columns: %w[2 3 4 5 6], min_cell: %w[compact card wide]} : {}),
      **(kind == :stack ? {dividers: :bool} : {})) do |n, &after_children|
      div(**attrs(n), class: "bpu-#{kind}", data_gap: n.fetch(:gap, "md"), data_align: n[:align],
          data_justify: n[:justify], data_columns: n[:columns], data_bpu_min_cell: n[:min_cell],
          data_bpu_width: n[:width], data_bpu_padding: n[:padding], data_bpu_indent: n[:indent],
          data_bpu_dividers: n[:dividers], role: n[:label] && "group", aria_label: n[:label], hidden: n[:hidden]) do
        if n[:dividers]
          seen = false
          n[:children].each do |child|
            unless child[:ui] == 'hidden_field'
              div(class: 'bpu-divider', aria_hidden: 'true') if seen
              seen = true
            end
            draw(child)
          end
        else
          nodes(n[:children])
        end
        after_children&.call
      end
    end
  end
end
