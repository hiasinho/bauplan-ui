# frozen_string_literal: true

module BauplanUI
  # The trigger always renders one non-submitting button. The overlay owns its
  # relationships and expanded state, including when nested in a Rails form.
  OVERLAY_TRIGGER = {node: [:action]}.freeze
  OVERLAY_RULES = [{opener: :trigger}].freeze
  # A modal the server renders open needs no trigger. Naming either one says how it is reached.
  OVERLAY_OPEN = {trigger: OVERLAY_TRIGGER, open: :bool}.freeze
  OVERLAY_OPEN_RULES = [*OVERLAY_RULES, {any: %i[trigger open]}].freeze
  OVERLAY_BODY = {slot: %i[layout action control content group media], min: 1}.freeze
  OVERLAY_ITEM = INTERACTION.merge(icon: :icon, value: :text, detail: :text).freeze
  COMMAND_ITEMS = {list: {record: {label: :text}, optional: OVERLAY_ITEM}}.freeze
  OVERLAY_ITEMS = {
    list: {menu_item: true, record: {label: :text}, optional: OVERLAY_ITEM.merge(data: :attrs, checked: :bool, current: :bool, dialog: :id, form: :id)}
  }.freeze

  OPENER_APPEARANCES = %i[button bare block].freeze

  # Project-specific visuals inside a single library-owned, non-submitting button.
  # The block supplies phrasing content only, never the surrounding control.
  # The registration chooses how much of the button shows: button keeps the library
  # face, bare is as wide as its content, block fills the available width. Nodes cannot.
  def self.register_opener(name, appearance: :button, required: {}, optional: {}, description: nil, example: nil, &content)
    raise ArgumentError, "opener content required" unless content
    unless OPENER_APPEARANCES.include?(appearance)
      raise ArgumentError, "appearance: expected one of #{OPENER_APPEARANCES.map(&:inspect).join(', ')}"
    end
    keys = required.keys + optional.keys
    reserved = BASE.keys + INTERACTION.keys + %i[ui label appearance disabled type close command commandfor form name value formaction formnovalidate]
    unless keys.all?(Symbol) && keys.uniq == keys && (keys & reserved).empty?
      raise ArgumentError, "use unique, non-reserved symbol keys for opener props"
    end
    face, body, chromeless = appearance == :button ? %w[bpu-btn bpu-btn-body] : ["bpu-opener", "bpu-opener-body", appearance.to_s]
    register(name, kind: :action, required: {label: :text}.merge(required),
             optional: BASE.merge(disabled: :bool).merge(optional), description: description, example: example) do |n|
      button(**attrs(n), type: "button", class: face, data_bpu_appearance: chromeless,
             aria_label: n[:label], commandfor: n[:commandfor], command: n[:command]) do
        span(class: body) { instance_exec(n.slice(:label, *keys), &content) }
      end
    end
    registry.fetch(name.to_s).merge!(opener: true, opener_appearance: appearance)
  end

  class View
    def overlay(n, popup = "dialog")
      key = next_id
      div(**attrs(n), class: "bpu-overlay", data_bpu_overlay: n[:ui], data_bpu_align: n[:align]) do
        if n[:trigger]
          aria = case n[:ui]
          when "tooltip" then {describedby: key}
          when "toast" then {controls: key}
          else {controls: key, haspopup: popup, expanded: n[:open] ? "true" : "false"}
          end
          trigger = n[:trigger]
          if %w[sheet drawer alert_dialog command].include?(n[:ui])
            trigger = trigger.merge(commandfor: key, command: "show-modal")
          end
          data = trigger.fetch(:data, {}).merge("bpu-opener" => "true")
          aria = trigger.fetch(:aria, {}).merge(aria.transform_keys(&:to_s))
          draw(trigger.merge(aria: aria, data: data))
        end
        yield key
      end
    end

    def overlay_close(label, key = nil)
      draw_button(label: label, icon: "x", variant: "ghost", size: "sm", icon_only: true,
                  commandfor: key, command: key && "close", data: {"bpu-overlay-dismiss" => "true"})
    end

    def overlay_items(items, key, command: false)
      items.each_with_index do |item, index|
        checkbox = item.key?(:checked)
        role = command ? "option" : "menuitem"
        role = "menuitemcheckbox" if checkbox
        dialog_id, form = item.values_at(:dialog, :form) unless item[:disabled]
        action_tag(item, **attrs(item.slice(:data)), class: "bpu-menu-item", id: part_id(key, "item-#{index}"), tabindex: -1,
            type: form && "submit", form: form, role: role, aria_selected: command ? "false" : nil, aria_checked: item[:checked]&.to_s,
            aria_current: item[:current] ? "page" : nil,
            aria_disabled: item[:disabled] ? "true" : nil, aria_haspopup: dialog_id && "dialog",
            data_bpu_dialog: dialog_id, data_bpu_value: item.fetch(:value, item[:label])) do
          span(class: "bpu-indicator") { glyph("check") } if checkbox
          glyph(item[:icon]) if item[:icon]
          span(class: "bpu-item-label") { plain item[:label] }
          small(class: "bpu-item-detail") { plain item[:detail] } if item[:detail]
        end
      end
    end

    # A disabled current link stays marked: it still says where the reader is.
    def overlay_menu(items, key, label, path, data: nil)
      current = items.each_index.select { |index| items[index][:current] }
      current.each do |index|
        next if items[index][:href] && !BauplanUI.mutation?(items[index])
        BauplanUI.fail_at("#{path}[#{index}].current", "requires a GET href")
      end
      BauplanUI.fail_at("#{path}[#{current[1]}].current", "only one item per menu may be current") if current.size > 1
      div(**attrs(data: data), id: key, class: "bpu-float bpu-menu", popover: "manual", role: "menu", aria_label: label) do
        overlay_items(items, key)
      end
    end
  end

  register :alert_dialog, kind: :action,
    required: {title: :text, description: :text, confirm: :text},
    optional: BASE.merge(OVERLAY_OPEN).merge(cancel: :text, tone: %w[danger neutral],
                         accept: {record: {}, optional: INTERACTION.except(:confirm)}), rules: OVERLAY_OPEN_RULES do |n|
    BauplanUI.fail_at("alert_dialog.accept", "requires href or action") if n[:accept] && !BauplanUI.bound?(n[:accept])
    overlay(n) do |key|
      danger = n[:tone] == "danger"
      dialog(id: key, class: "bpu-panel bpu-modal", role: "alertdialog", open: n[:open],
             aria_labelledby: part_id(key, "title"), aria_describedby: part_id(key, "description")) do
        span(class: "bpu-alert-dialog-icon", data_tone: danger ? "danger" : "accent") do
          glyph(danger ? "triangle-exclamation-point" : "info")
        end
        div(class: "bpu-stack", data_gap: "xs") do
          h2(id: part_id(key, "title"), class: "bpu-text", data_role: "heading") { plain n[:title] }
          p(id: part_id(key, "description"), class: "bpu-text", data_role: "muted") { plain n[:description] }
        end
        div(class: "bpu-cluster", data_justify: "end", data_gap: "sm") do
          draw_button(label: n.fetch(:cancel) { ui_t("alert_dialog.cancel") }, commandfor: key, command: "close",
                      data: {"bpu-overlay-dismiss" => "true"})
          binding = n[:accept] || {commandfor: key, command: "close"}
          draw_button(**binding, label: n[:confirm], variant: danger ? "danger" : "primary",
                      data: {"bpu-confirm" => "true"})
        end
      end
    end
  end

  %i[drawer sheet].each do |kind|
    register kind, kind: :action,
      required: {title: :text, children: OVERLAY_BODY},
      optional: BASE.merge(OVERLAY_OPEN).merge(description: :text, footer: ACTIONS, dialog_data: :attrs,
                           **(kind == :sheet ? {side: %w[start end]} : {})), rules: OVERLAY_OPEN_RULES do |n|
      overlay(n) do |key|
        # A bare open attribute is the no-script fallback. The script promotes it to a modal.
        dialog(**attrs(data: n[:dialog_data]), id: key, class: "bpu-panel bpu-modal bpu-#{kind}", open: n[:open],
               aria_labelledby: part_id(key, "title"),
               aria_describedby: n[:description] && part_id(key, "description"),
               data_bpu_side: kind == :sheet ? n.fetch(:side, "end") : nil) do
          div(class: "bpu-drawer-handle", aria_hidden: "true") if kind == :drawer
          content = proc do
            div(class: "bpu-split", data_gap: "sm") do
              draw_text(text: n[:title], role: "heading", id: part_id(key, "title"))
              overlay_close(ui_t("#{kind}.close"), key)
            end
            draw_text(text: n[:description], role: "muted", id: part_id(key, "description")) if n[:description]
            nodes(n[:children])
          end
          # The body scrolls above a sheet's footer. As a panel it keeps the spacing of its direct children.
          kind == :sheet && n[:footer] ? div(class: "bpu-panel bpu-sheet-body", &content) : content.call
          panel_footer(n.merge(footer: n[:footer]&.map do |item|
            item[:close] ? item.merge(commandfor: key, command: "close") : item
          end))
        end
      end
    end
  end

  %i[popover hover_card].each do |kind|
    register kind, kind: :action,
      required: {trigger: OVERLAY_TRIGGER, children: OVERLAY_BODY},
      optional: BASE.merge(title: :text, align: %w[start center end],
                           **(kind == :popover ? {popover_data: :attrs} : {})), rules: OVERLAY_RULES do |n|
      overlay(n) do |key|
        div(**attrs(data: n[:popover_data]), id: key, class: "bpu-float bpu-popover bpu-stack", popover: "manual", tabindex: -1,
            role: "dialog", aria_label: n.fetch(:title, n[:trigger][:label])) do
          draw_text(text: n[:title], role: "heading") if n[:title]
          nodes(n[:children])
        end
      end
    end
  end

  register :tooltip, kind: :action, required: {trigger: OVERLAY_TRIGGER, text: :text},
    optional: BASE.merge(align: %w[start center end]), rules: OVERLAY_RULES do |n|
    overlay(n) do |key|
      div(id: key, class: "bpu-float bpu-tip", popover: "manual", role: "tooltip") { plain n[:text] }
    end
  end

  %i[dropdown_menu context_menu].each do |kind|
    register kind, kind: :action, required: {trigger: OVERLAY_TRIGGER, items: OVERLAY_ITEMS},
      optional: BASE.merge(align: %w[start center end], popover_data: :attrs), rules: OVERLAY_RULES do |n|
      overlay(n, "menu") do |key|
        overlay_menu(n[:items], key, n[:trigger][:label], "#{kind}.items", data: n[:popover_data])
      end
    end
  end

  register :menubar, kind: :group,
    required: {label: :text, menus: {list: {record: {label: :text, items: OVERLAY_ITEMS}}}},
    optional: BASE do |n|
    div(**attrs(n), class: "bpu-menubar", role: "menubar", aria_label: n[:label]) do
      n[:menus].each_with_index do |menu, index|
        key = next_id
        div(class: "bpu-overlay", role: "none", data_bpu_overlay: "menubar") do
          button(class: "bpu-menu-trigger", type: "button", role: "menuitem", tabindex: index.zero? ? 0 : -1,
                 aria_haspopup: "menu", aria_expanded: "false", aria_controls: key, data_bpu_opener: true) do
            plain menu[:label]
          end
          overlay_menu(menu[:items], key, menu[:label], "menubar.menus[#{index}].items")
        end
      end
    end
  end

  register :command, kind: :action, required: {trigger: OVERLAY_TRIGGER, label: :text, items: COMMAND_ITEMS},
    optional: BASE.merge(placeholder: :text, empty: :text), rules: OVERLAY_RULES do |n|
    overlay(n) do |key|
      dialog(id: key, class: "bpu-panel bpu-modal bpu-command", aria_label: n[:label]) do
        div(class: "bpu-command-search") do
          glyph("search")
          input(type: "text", class: "bpu-command-input", role: "combobox", autocomplete: "off",
                aria_autocomplete: "list", aria_label: n[:label], aria_expanded: "true",
                aria_controls: part_id(key, "list"), placeholder: n.fetch(:placeholder, n[:label]))
          overlay_close(ui_t("command.close"), key)
        end
        div(class: "bpu-command-list", role: "listbox", id: part_id(key, "list"), aria_label: n[:label]) do
          overlay_items(n[:items], key, command: true)
        end
        div(class: "bpu-command-empty", role: "status", hidden: true) { plain n.fetch(:empty) { ui_t("command.empty") } }
      end
    end
  end

  register :toast, kind: :action, required: {title: :text},
    optional: BASE.merge(trigger: OVERLAY_TRIGGER, description: :text, tone: TONES,
                         duration: {integer: [0, 60_000]}, link: {record: {label: :text}, optional: INTERACTION}), rules: OVERLAY_RULES do |n|
    BauplanUI.fail_at("toast.link", "requires href or action") if n[:link] && !BauplanUI.bound?(n[:link])
    overlay(n) do |key|
      tone = n.fetch(:tone, "neutral")
      div(class: "bpu-sr bpu-toast-live", role: tone == "danger" ? "alert" : "status", aria_atomic: "true")
      div(class: "bpu-toast", id: key, popover: "manual", data_tone: tone,
          data_bpu_duration: n.fetch(:duration, 6000)) do
        glyph({"danger" => "circle-x", "positive" => "circle-check", "warning" => "triangle-exclamation-point"}.fetch(tone, "info"))
        div(class: "bpu-stack", data_gap: "xs") do
          strong(class: "bpu-toast-title") { plain n[:title] }
          draw_text(text: n[:description], role: "muted") if n[:description]
          action_tag(n[:link], class: "bpu-toast-link") { plain n[:link][:label] } if n[:link]
        end
        overlay_close(ui_t("toast.dismiss"))
      end
    end
  end
end
