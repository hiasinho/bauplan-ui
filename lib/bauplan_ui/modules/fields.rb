# frozen_string_literal: true
# Field structure and the two list-shaped controls. Everything submits natively: multi_select is a
# set of real checkboxes sharing a Rails array name, file_upload is one real file input, fieldset is
# a real fieldset and error_summary links to field ids. fields.js adds search, the selection summary,
# the selected-file list and focus handling on top of markup that already works.
require_relative "forms"

module BauplanUI
  FIELD_ERROR = {record: {message: :text}, optional: {field: :id}}.freeze
  FIELD_FILE = {record: {value: :text, label: :text}, optional: {detail: :text, keep: :bool}}.freeze
  FIELD_BODY = {slot: %i[layout action control content group], min: 1}.freeze

  class View
    def fields_described(*ids) = ids.compact.then { |list| list.empty? ? nil : list.join(" ") }

    def fields_option(n, o, chosen)
      label(class: "bpu-choice bpu-multi-select-option", data_kind: "checkbox") do
        input(type: "checkbox", name: n[:name], value: o[:value], checked: chosen.include?(o[:value]),
              disabled: o[:disabled], data_bpu_label: o[:label])
        span(class: "bpu-indicator") { glyph("check") }
        img(src: o[:src], alt: "") if o[:src]
        glyph(o[:icon]) if o[:icon] && !o[:src]
        span do
          plain o[:label]
          small { plain o[:hint] } if o[:hint]
        end
      end
    end

    # Saved files are native checkboxes holding signed IDs, so keeping and removing work without the script.
    # They precede the file input: for a single attachment the last value wins, so a new file replaces the old one.
    def fields_files(n)
      input(type: "hidden", name: n[:name], value: "", autocomplete: "off", disabled: n[:disabled])
      ul(class: "bpu-file-kept", aria_label: "Current files for #{n[:label]}") do
        n[:files].each do |file|
          li(class: "bpu-file-item") do
            glyph("file")
            span(class: "bpu-file-name", title: file[:label]) { plain file[:label] }
            span(class: "bpu-file-size") { plain file[:detail] } if file[:detail]
            label(class: "bpu-choice bpu-file-keep", data_kind: "checkbox") do
              input(type: "checkbox", name: n[:name], value: file[:value], checked: file.fetch(:keep, true), disabled: n[:disabled])
              span(class: "bpu-indicator") { glyph("check") }
              span do
                plain "Keep"
                span(class: "bpu-sr") { plain " #{file[:label]}" }
              end
            end
          end
        end
      end
    end
  end

  register :fieldset, kind: :group, required: {label: :text, children: FIELD_BODY},
    optional: BASE.merge(description: :text, hint: :text, error: :text, disabled: :bool, required: :bool,
      hidden_label: :bool, variant: %w[plain outline], gap: GAP) do |n|
    key = n.fetch(:id) { next_id }
    fieldset(**attrs(n), id: key, class: "bpu-fieldset", data_variant: n.fetch(:variant, "plain"),
             aria_describedby: fields_described(n[:description] && part_id(key, "description"), forms_described(n, key)),
             aria_invalid: n[:error] ? "true" : nil) do
      forms_legend(n)
      p(id: part_id(key, "description"), class: "bpu-fieldset-description") { plain n[:description] } if n[:description]
      div(class: "bpu-stack bpu-fieldset-body", data_gap: n.fetch(:gap, "md")) { nodes(n[:children]) }
      forms_help(n, key)
    end
  end

  register :error_summary, kind: :content, required: {title: :text, errors: {list: FIELD_ERROR}},
    optional: BASE.merge(description: :text, focus: :bool) do |n|
    key = n.fetch(:id) { next_id }
    # tabindex -1 lets the page, Turbo or the app move focus here after a failed submit without adding a tab stop.
    div(**attrs(n), id: key, class: "bpu-error-summary", role: "alert", tabindex: -1, autofocus: n[:focus],
        aria_labelledby: part_id(key, "title")) do
      span(class: "bpu-error-summary-icon") { glyph("circle-exclamation-point") }
      div(class: "bpu-error-summary-body") do
        h2(id: part_id(key, "title")) { plain n[:title] }
        p { plain n[:description] } if n[:description]
        ul do
          n[:errors].each do |error|
            li do
              if error[:field] && @reserved_ids[error[:field]] != 'hidden_field'
                a(href: "##{error[:field]}") { plain error[:message] }
              else
                plain error[:message]
              end
            end
          end
        end
      end
    end
  end

  register :multi_select, kind: :control, required: {label: :text, name: :text, options: {list: FORM_COMBO_OPTION, min: 0}},
    optional: BASE.merge(values: {list: :text, min: 0}, placeholder: :text, empty: :text, variant: %w[popover inline],
      size: FORM_SIZES, searchable: :bool, include_hidden: :bool, hint: :text, error: :text, required: :bool,
      disabled: :bool, hidden_label: :bool) do |n|
    forms_fail(n, :name, "must end with [] so the checked values arrive as an array") unless n[:name].end_with?("[]")
    forms_unique(n, n[:options])
    chosen = n.fetch(:values, [])
    forms_fail(n, :values, "values must be unique") unless chosen.uniq.length == chosen.length
    chosen.each { |value| forms_member(n, n[:options], value, :values) }
    key = n.fetch(:id) { next_id }
    inline = n[:variant] == "inline"
    empty = n[:options].empty?
    picked = n[:options].select { |o| chosen.include?(o[:value]) }
    placeholder = n.fetch(:placeholder, "Select…")
    described = forms_described(n, key)
    fieldset(**attrs(n.except(:name)), id: key, class: "bpu-multi-select", data_bpu_multi_select: (!empty || nil),
             data_variant: inline ? "inline" : "popover", data_size: n[:size], data_bpu_required: (n[:required] && !empty) || nil,
             aria_describedby: described, aria_invalid: n[:error] ? "true" : nil) do
      legend(id: part_id(key, "label"), class: n[:hidden_label] ? "bpu-sr" : nil) do
        plain n[:label]
        forms_required_mark if n[:required]
      end
      if empty
        empty_text = n.fetch(:empty, "No options available")
        # Omit the empty hidden input when there are no options so submitting never silently clears an association.
        if inline
          div(id: part_id(key, "panel"), class: "bpu-multi-select-panel") do
            div(class: "bpu-multi-select-empty", role: "status") { plain empty_text }
          end
        else
          button(type: "button", id: part_id(key, "trigger"), class: "bpu-multi-select-trigger", disabled: true,
                 aria_labelledby: [part_id(key, "label"), part_id(key, "value")].join(" "), aria_describedby: described) do
            span(id: part_id(key, "value"), class: "bpu-multi-select-value", data_bpu_empty: true) { plain empty_text }
            glyph("chevrons-up-down")
          end
        end
      else
        # Rails convention: an empty member keeps the key in params when every box is unchecked.
        input(type: "hidden", name: n[:name], value: "", autocomplete: "off") if n.fetch(:include_hidden, true)
        unless inline
          button(type: "button", id: part_id(key, "trigger"), class: "bpu-multi-select-trigger", popovertarget: part_id(key, "panel"),
                 aria_labelledby: [part_id(key, "label"), part_id(key, "value"), part_id(key, "count")].join(" "), aria_describedby: described) do
            # Everything visible on the button is part of its name (WCAG 2.5.3), joined the way it reads.
            span(id: part_id(key, "value"), class: "bpu-multi-select-value", data_bpu_placeholder: placeholder, data_bpu_empty: picked.empty?) do
              plain picked.empty? ? placeholder : picked.map { |o| o[:label] }.join(", ")
            end
            whitespace
            span(id: part_id(key, "count"), class: "bpu-multi-select-count", hidden: picked.empty?) do
              span(data_bpu_selected: true) { plain picked.length.to_s }
              span(class: "bpu-sr") { plain " selected" }
            end
            glyph("chevrons-up-down")
          end
        end
        div(id: part_id(key, "panel"), class: "bpu-multi-select-panel", popover: inline ? nil : "auto") do
          if n.fetch(:searchable, true)
            div(class: "bpu-multi-select-search") do
              glyph("search")
              input(type: "search", aria_label: "Search #{n[:label]}", aria_controls: part_id(key, "list"), placeholder: "Search",
                    autocomplete: "off", autocapitalize: "none", spellcheck: "false", enterkeyhint: "search")
            end
          end
          div(id: part_id(key, "list"), class: "bpu-multi-select-list") do
            index = 0
            n[:options].chunk_while { |a, b| a[:group] == b[:group] }.each do |run|
              index += 1
              if run.first[:group]
                heading = part_id(key, "group-#{index}")
                div(role: "group", aria_labelledby: heading) do
                  div(id: heading, class: "bpu-multi-select-heading") { plain run.first[:group] }
                  run.each { |o| fields_option(n, o, chosen) }
                end
              else
                run.each { |o| fields_option(n, o, chosen) }
              end
            end
          end
          div(class: "bpu-multi-select-empty", role: "status", hidden: true) { plain n.fetch(:empty, "No matches") }
          div(class: "bpu-multi-select-foot") do
            span do
              span(data_bpu_selected: true) { plain picked.length.to_s }
              plain " selected"
            end
            button(type: "button", class: "bpu-btn", data_variant: "ghost", data_size: "sm", data_bpu_clear: true,
                   disabled: picked.none? { |o| !o[:disabled] }) do
              span(class: "bpu-btn-body") do
                span do
                  plain "Clear"
                  span(class: "bpu-sr") { plain " #{n[:label]}" }
                end
              end
            end
          end
        end
      end
      forms_help(n, key)
    end
  end

  register :file_upload, kind: :control, required: {label: :text},
    optional: FORM_FIELD.merge(accept: :text, multiple: :bool, prompt: :text, description: :text, icon: :icon,
      files: {list: FIELD_FILE, min: 0}) do |n|
    if n[:multiple] && n[:name] && !n[:name].end_with?("[]")
      forms_fail(n, :name, "must end with [] when multiple so the files arrive as an array")
    end
    files = n.fetch(:files, [])
    if files.any?
      forms_fail(n, :name, "required to keep or remove files") unless n[:name]
      forms_fail(n, :files, "only one file unless multiple") if files.length > 1 && !n[:multiple]
      forms_fail(n, :files, "file values must be unique") unless files.map { |file| file[:value] }.uniq.length == files.length
    end
    key = n.fetch(:id) { next_id }
    control = forms_control(n, key)
    control[:required] = nil if files.any? { |file| file.fetch(:keep, true) }
    control[:aria_describedby] = fields_described(n[:description] && part_id(key, "description"), control[:aria_describedby])
    forms_field(n, key) do
      div(class: "bpu-file-upload", data_bpu_upload: true, data_bpu_required: files.any? && n[:required]) do
        fields_files(n) if files.any?
        div(class: "bpu-file-drop") do
          glyph(n.fetch(:icon, "upload"))
          # The prompt replaces the native button text once fields.js stretches the input over the zone.
          span(class: "bpu-file-prompt", aria_hidden: "true") do
            plain n.fetch(:prompt) { n[:multiple] ? "Choose files or drop them here" : "Choose a file or drop it here" }
          end
          input(**control, type: "file", accept: n[:accept], multiple: n[:multiple])
          small(id: part_id(key, "description")) { plain n[:description] } if n[:description]
        end
        ul(class: "bpu-file-list", aria_label: "Selected for #{n[:label]}", aria_live: "polite")
        template do
          li(class: "bpu-file-item") do
            glyph("file")
            span(class: "bpu-file-name")
            span(class: "bpu-file-size")
            button(type: "button", class: "bpu-btn", data_variant: "ghost", data_size: "sm", data_square: true,
                   data_bpu_file_remove: true, title: "Remove") do
              span(class: "bpu-btn-body") do
                glyph("x")
                span(class: "bpu-sr") { plain "Remove" }
              end
            end
            span(class: "bpu-file-error", hidden: true) { plain "Upload failed. Submit again to retry." }
            progress(class: "bpu-file-progress", max: 100, value: 0, hidden: true)
          end
        end
      end
    end
  end
end
