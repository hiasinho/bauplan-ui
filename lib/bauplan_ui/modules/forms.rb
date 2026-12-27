# frozen_string_literal: true
# Form controls. Every control here is a native form element first: values live in the DOM,
# submit with their form owner and announce through the bubbling `input`/`change` events.
# forms.js only adds what the platform lacks (combobox list, OTP slots, slider fill).
module BauplanUI
  FORM_SIZES = %w[sm md lg].freeze
  FORM_FIELD = CONTROL.merge(hint: :inline, error: :text, required: :bool, hidden_label: :bool).freeze
  FORM_OPTION = {record: {value: :text, label: :text}, optional: {hint: :text, icon: :icon, disabled: :bool}}.freeze
  FORM_SELECT_OPTION = {record: {value: :string, label: :text}, optional: {group: :text, disabled: :bool}}.freeze
  FORM_COMBO_OPTION = {record: {value: :text, label: :text},
                       optional: {hint: :text, group: :text, icon: :icon, src: :src, disabled: :bool}}.freeze
  FORM_INPUT_MODES = %w[text decimal numeric tel search email url].freeze
  # English defaults of the strings forms.js rewrites; hosts translate bauplan_ui.slider.*.
  SLIDER_MESSAGES = ENGLISH.fetch(:slider).slice(*%i[value_text]).freeze

  class View
    # Cross-field checks that the declarative rules cannot express run before any markup is emitted.
    def forms_fail(n, prop, message) = BauplanUI.fail_at("#{n[:ui]}.#{prop}", message)

    def forms_unique(n, options)
      values = options.map { |o| o[:value] }
      forms_fail(n, :options, "option values must be unique") unless values.uniq.length == values.length
    end

    def forms_member(n, options, value, prop = :value)
      return if value.nil? || options.any? { |o| o[:value] == value }
      BauplanUI.unknown("#{n[:ui]}.#{prop}", value, options.map { |o| o[:value] })
    end

    def forms_required_mark
      span(class: "bpu-form-req", aria_hidden: "true") { plain "*" }
    end

    def forms_help(n, key)
      span(id: part_id(key, "hint"), class: "bpu-form-help") { inline_text(n[:hint]) } if n[:hint]
      span(id: part_id(key, "error"), class: "bpu-form-help", data_error: true) { plain n[:error] } if n[:error]
    end

    def forms_described(n, key)
      ids = [(n[:hint] && part_id(key, "hint")), (n[:error] && part_id(key, "error"))].compact
      ids.empty? ? nil : ids.join(" ")
    end

    def forms_control(n, key)
      attrs(n).merge(id: key, required: n[:required], autofocus: n[:autofocus], aria_invalid: n[:error] ? "true" : nil,
                     aria_describedby: forms_described(n, key))
    end

    # Label, control and help text share one frame so every control gets the same spacing and wiring.
    def forms_field(n, key, count: nil)
      div(class: "bpu-field", data_size: n[:size]) do
        div(class: "bpu-form-head") do
          label(for: key, class: n[:hidden_label] ? "bpu-sr" : nil) do
            plain n[:label]
            forms_required_mark if n[:required]
          end
          if count
            span(class: "bpu-form-count", data_bpu_count: count, aria_hidden: "true") { plain "#{n[:value].to_s.length}/#{count}" }
          end
        end
        yield
        forms_help(n, key)
      end
    end

    def forms_legend(n)
      legend(class: n[:hidden_label] ? "bpu-sr" : nil) do
        plain n[:label]
        forms_required_mark if n[:required]
      end
    end

    def forms_number(value) = value.is_a?(Float) && value == value.to_i ? value.to_i : value

    def forms_toggle(input, n, size:, variant:, icon_only:)
      label(class: "bpu-toggle") do
        input(class: "bpu-sr", **input)
        span(class: "bpu-btn", data_variant: variant, data_size: size, data_square: icon_only, title: icon_only ? n[:label] : nil) do
          span(class: "bpu-btn-body") do
            glyph(n[:icon]) if n[:icon]
            span(class: icon_only ? "bpu-sr" : nil) { plain n[:label] }
          end
        end
      end
    end
  end

  register :label, kind: :content, required: {text: :text},
    optional: BASE.merge(for: :id, required: :bool, detail: :text, icon: :icon) do |n|
    tag(n[:for] ? :label : :span, **attrs(n), for: n[:for], class: "bpu-label") do
      glyph(n[:icon]) if n[:icon]
      span do
        plain n[:text]
        forms_required_mark if n[:required]
      end
      small { plain n[:detail] } if n[:detail]
    end
  end

  register :hidden_field, kind: :control, required: {name: :text, value: :string},
    optional: CONTROL.except(:name, :aria) do |n|
    input(**attrs(n), class: "bpu-hidden-field", type: "hidden", value: n[:value], autocomplete: "off")
  end

  register :input, kind: :control, required: {label: :text},
    optional: FORM_FIELD.merge(
      form: :id, type: %w[text search email password number url tel date time datetime-local month week color file],
      value: :string, placeholder: :string, autocomplete: :text, autofocus: :bool, inputmode: FORM_INPUT_MODES, icon: :icon,
      size: FORM_SIZES, readonly: :bool, min: :text, max: :text, step: :text, minlength: {integer: [0, 10_000]},
      maxlength: {integer: [1, 10_000]}, pattern: :text, suggestions: :labels, count: :bool, accept: :text, multiple: :bool),
    rules: [{when: {count: true}, require: :maxlength},
            {when: {type: "file"}, exclude: %i[value placeholder suggestions count icon]},
            {when: {type: "color"}, exclude: %i[placeholder suggestions count icon]}] do |n|
    type = n.fetch(:type, "text")
    forms_fail(n, :multiple, "only file and email inputs accept multiple") if n[:multiple] && !%w[file email].include?(type)
    forms_fail(n, :accept, "only file inputs accept a type filter") if n[:accept] && type != "file"
    forms_fail(n, :value, "longer than maxlength") if n[:maxlength] && !n[:error] && n[:value].to_s.length > n[:maxlength]
    key = n.fetch(:id) { next_id }
    forms_field(n, key, count: n[:count] && n[:maxlength]) do
      div(class: "bpu-input", data_type: type) do
        glyph(n[:icon]) if n[:icon]
        input(**forms_control(n, key), form: n[:form], type: type, value: n[:value], placeholder: n[:placeholder],
              autocomplete: n[:autocomplete], inputmode: n[:inputmode], readonly: n[:readonly], min: n[:min], max: n[:max],
              step: n[:step], minlength: n[:minlength], maxlength: n[:maxlength], pattern: n[:pattern],
              accept: n[:accept], multiple: n[:multiple], list: n[:suggestions] ? part_id(key, "list") : nil)
        if n[:suggestions]
          datalist(id: part_id(key, "list")) { n[:suggestions].each { |item| option(value: item) } }
        end
      end
    end
  end

  register :textarea, kind: :control, required: {label: :text},
    optional: FORM_FIELD.merge(form: :id, value: :string, placeholder: :string, rows: {integer: [2, 24]}, readonly: :bool,
      minlength: {integer: [0, 100_000]}, maxlength: {integer: [1, 100_000]}, count: :bool,
      resize: %w[none vertical auto], autocomplete: :text, autofocus: :bool),
    rules: [{when: {count: true}, require: :maxlength}] do |n|
    forms_fail(n, :value, "longer than maxlength") if n[:maxlength] && !n[:error] && n[:value].to_s.length > n[:maxlength]
    key = n.fetch(:id) { next_id }
    forms_field(n, key, count: n[:count] && n[:maxlength]) do
      textarea(**forms_control(n, key), form: n[:form], class: "bpu-textarea", rows: n.fetch(:rows, 4), placeholder: n[:placeholder],
               readonly: n[:readonly], minlength: n[:minlength], maxlength: n[:maxlength], autocomplete: n[:autocomplete],
               data_resize: n.fetch(:resize, "vertical")) {
                 # The HTML parser strips a single initial line break from a textarea.
                 value = n[:value].to_s
                 plain "\n" if value.start_with?("\n", "\r")
                 plain value
               }
    end
  end

  # An option with value "" is a choice like any other, and value: "" selects it. The placeholder is the
  # prompt and submits "" too, so a node has one or the other. Without value nothing is marked as chosen.
  register :native_select, kind: :control, required: {label: :text, options: {list: FORM_SELECT_OPTION, min: 0}},
    optional: FORM_FIELD.merge(form: :id, value: :string, placeholder: :text, empty: :text, size: FORM_SIZES, autocomplete: :text, autofocus: :bool) do |n|
    forms_unique(n, n[:options])
    blank = n[:options].index { |o| o[:value] == "" }
    forms_fail(n, :placeholder, 'submits "" like the option with value ""; keep one of them') if blank && n[:placeholder]
    # Browsers treat "" as missing only on a first, ungrouped option. Anywhere else required would pass it.
    if n[:required] && blank && (blank.positive? || n[:options][blank][:group])
      forms_fail(n, :required, 'a "" option satisfies required unless it comes first without a group')
    end
    # value: "" without such an option means the prompt, as a params round trip sends it.
    forms_member(n, n[:options], n[:value]) unless n[:value] == "" && n[:placeholder]
    key = n.fetch(:id) { next_id }
    empty = n[:options].empty?
    control = forms_control(n, key)
    if empty
      control[:disabled] = true
      control[:data_bpu_empty] = true unless n[:disabled]
    end
    draw_option = ->(o) { option(value: o[:value], selected: o[:value] == n[:value], disabled: o[:disabled]) { plain o[:label] } }
    forms_field(n, key) do
      div(class: "bpu-input") do
        select(**control, form: n[:form], autocomplete: n[:autocomplete]) do
          if empty
            # Disable an empty select so submitting the form does not silently clear an existing value.
            option(value: "", selected: true, disabled: true) { plain n.fetch(:empty) { n[:placeholder] || ui_t("native_select.no_options") } }
          elsif n[:placeholder]
            # An empty value keeps `required` meaningful: the browser refuses to submit the prompt.
            option(value: "", selected: n[:value].to_s.empty?, disabled: n[:required], hidden: n[:required]) { plain n[:placeholder] }
          end
          n[:options].chunk_while { |a, b| a[:group] == b[:group] }.each do |run|
            if run.first[:group]
              optgroup(label: run.first[:group]) { run.each(&draw_option) }
            else
              run.each(&draw_option)
            end
          end
        end
        glyph("chevron-down")
      end
    end
  end

  register :input_group, kind: :control, required: {label: :text},
    optional: FORM_FIELD.merge(type: %w[text search email password number url tel], value: :string, placeholder: :string,
      autocomplete: :text, inputmode: FORM_INPUT_MODES, icon: :icon, prefix: :text, suffix: :text, size: FORM_SIZES,
      readonly: :bool, min: :text, max: :text, step: :text, maxlength: {integer: [1, 10_000]}, reveal: :bool,
      leading: {slot: [:action]}, trailing: {slot: [:action]}),
    rules: [{when: {reveal: true}, require: :type}] do |n|
    type = n.fetch(:type, "text")
    forms_fail(n, :reveal, "only password inputs can be revealed") if n[:reveal] && type != "password"
    unless n[:prefix] || n[:suffix] || n[:icon] || n[:reveal] || n[:leading]&.any? || n[:trailing]&.any?
      forms_fail(n, :prefix, "give the group an addon (prefix, suffix, icon, reveal, leading or trailing) or use input")
    end
    forms_fail(n, :value, "longer than maxlength") if n[:maxlength] && !n[:error] && n[:value].to_s.length > n[:maxlength]
    key = n.fetch(:id) { next_id }
    forms_field(n, key) do
      div(class: "bpu-input-group") do
        div(class: "bpu-input-group-actions") { nodes(n[:leading]) } if n[:leading]&.any?
        span(class: "bpu-input-group-addon", data_side: "start") { plain n[:prefix] } if n[:prefix]
        glyph(n[:icon]) if n[:icon]
        input(**forms_control(n, key), type: type, value: n[:value], placeholder: n[:placeholder],
              autocomplete: n[:autocomplete], inputmode: n[:inputmode], readonly: n[:readonly], min: n[:min], max: n[:max],
              step: n[:step], maxlength: n[:maxlength])
        span(class: "bpu-input-group-addon", data_side: "end") { plain n[:suffix] } if n[:suffix]
        if n[:reveal] || n[:trailing]&.any?
          div(class: "bpu-input-group-actions") do
            if n[:reveal]
              show = ui_t("input_group.show", label: n[:label])
              button(type: "button", class: "bpu-btn", data_variant: "ghost", data_size: "sm", data_square: true,
                     data_bpu_reveal: true, aria_pressed: "false", aria_controls: key, title: show, disabled: n[:disabled]) do
                span(class: "bpu-btn-body") do
                  glyph("eye")
                  glyph("eye-off")
                  span(class: "bpu-sr") { plain show }
                end
              end
            end
            nodes(n[:trailing]) if n[:trailing]
          end
        end
      end
    end
  end

  register :input_otp, kind: :control, required: {label: :text},
    optional: FORM_FIELD.merge(length: {integer: [4, 8]}, value: :text, mode: %w[numeric alphanumeric],
      group: {integer: [2, 4]}, autosubmit: :bool) do |n|
    length = n.fetch(:length, 6)
    numeric = n.fetch(:mode, "numeric") == "numeric"
    chars = numeric ? "[0-9]" : "[A-Za-z0-9]"
    if n[:value] && !n[:value].match?(/\A#{chars}{1,#{length}}\z/)
      forms_fail(n, :value, "expected up to #{length} #{numeric ? 'digits' : 'letters or digits'}")
    end
    forms_fail(n, :group, "must divide length #{length} into more than one group") if n[:group] && (length % n[:group] != 0 || n[:group] == length)
    key = n.fetch(:id) { next_id }
    forms_field(n, key) do
      div(class: "bpu-otp", data_bpu_otp: n[:autosubmit] ? "submit" : "manual", data_mode: numeric ? "numeric" : "alphanumeric") do
        input(**forms_control(n, key), type: "text", inputmode: numeric ? "numeric" : "text", autocomplete: "one-time-code",
              autocapitalize: "characters", spellcheck: "false", maxlength: length, minlength: length,
              pattern: "#{chars}{#{length}}", value: n[:value], size: length)
        div(class: "bpu-otp-slots", aria_hidden: "true") do
          length.times do |i|
            span(class: "bpu-otp-sep") if n[:group] && i.positive? && (i % n[:group]).zero?
            span(class: "bpu-otp-slot") { plain n[:value].to_s[i].to_s }
          end
        end
      end
    end
  end

  register :radio_group, kind: :control, required: {label: :text, name: :text, options: {list: FORM_OPTION}},
    optional: BASE.merge(value: :text, orientation: %w[vertical horizontal], variant: %w[plain card], hint: :inline,
      error: :text, required: :bool, disabled: :bool, hidden_label: :bool) do |n|
    forms_unique(n, n[:options])
    forms_member(n, n[:options], n[:value])
    key = n.fetch(:id) { next_id }
    fieldset(**attrs(n.except(:name)), id: key, class: "bpu-radio-group", data_variant: n.fetch(:variant, "plain"),
             data_orientation: n.fetch(:orientation, "vertical"), aria_describedby: forms_described(n, key),
             aria_invalid: n[:error] ? "true" : nil) do
      forms_legend(n)
      div(class: "bpu-radio-options") do
        n[:options].each do |o|
          label(class: "bpu-choice", data_kind: "radio") do
            input(type: "radio", name: n[:name], value: o[:value], checked: o[:value] == n[:value],
                  required: n[:required], disabled: o[:disabled])
            span(class: "bpu-indicator")
            glyph(o[:icon]) if o[:icon]
            span do
              plain o[:label]
              small { plain o[:hint] } if o[:hint]
            end
          end
        end
      end
      forms_help(n, key)
    end
  end

  register :slider, kind: :control, required: {label: :text},
    optional: CONTROL.merge(min: :number, max: :number, step: :number, value: :number, unit: :text, marks: :labels,
      hint: :inline, hidden_label: :bool, hide_value: :bool) do |n|
    min, max, step = n.fetch(:min, 0), n.fetch(:max, 100), n.fetch(:step, 1)
    value = n.fetch(:value) { min }
    forms_fail(n, :max, "must be greater than min #{min}") unless max > min
    forms_fail(n, :step, "must be positive and no larger than the range") unless step.positive? && step <= max - min
    forms_fail(n, :value, "expected a value from #{min} to #{max}") unless value.between?(min, max)
    forms_fail(n, :marks, "expected at least two marks, first for min and last for max") if n[:marks] && n[:marks].length < 2
    key = n.fetch(:id) { next_id }
    unit = n[:unit]
    div(class: "bpu-slider", data_bpu_i18n: (ui_messages("slider", **SLIDER_MESSAGES) if unit)) do
      div(class: "bpu-form-head") do
        label(for: key, class: n[:hidden_label] ? "bpu-sr" : nil) { plain n[:label] }
        unless n[:hide_value]
          output(for: key, class: "bpu-slider-value") do
            span(data_bpu_value: true) { plain forms_number(value).to_s }
            span { plain n[:unit] } if n[:unit]
          end
        end
      end
      input(**attrs(n), id: key, type: "range", min: forms_number(min), max: forms_number(max), step: forms_number(step),
            value: forms_number(value), aria_describedby: forms_described(n, key),
            aria_valuetext: unit ? ui_t("slider.value_text", value: forms_number(value), unit: unit) : nil,
            data_bpu_unit: unit)
      div(class: "bpu-slider-marks", aria_hidden: "true") { n[:marks].each { |mark| span { plain mark } } } if n[:marks]
      forms_help(n, key)
    end
  end

  register :toggle, kind: :control, required: {label: :text},
    optional: CONTROL.merge(pressed: :bool, value: :string, unchecked: :string, include_hidden: :bool, icon: :icon,
      icon_only: :bool, size: FORM_SIZES, variant: %w[outline ghost]),
    rules: [{when: {icon_only: true}, require: :icon}] do |n|
    if n[:name] && n.fetch(:include_hidden, !n[:name].end_with?("[]"))
      input(type: "hidden", name: n[:name], value: n.fetch(:unchecked, "0"), disabled: n[:disabled], autocomplete: "off")
    end
    forms_toggle(attrs(n).merge(type: "checkbox", checked: n[:pressed], value: n.fetch(:value, "1")), n,
                 size: n.fetch(:size, "md"), variant: n.fetch(:variant, "outline"), icon_only: n[:icon_only])
  end

  register :toggle_group, kind: :control, required: {label: :text, name: :text, options: {list: FORM_OPTION}},
    optional: BASE.merge(type: %w[single multiple], value: :text, values: {list: :text}, size: FORM_SIZES,
      variant: %w[outline ghost], icon_only: :bool, disabled: :bool, hidden_label: :bool, required: :bool) do |n|
    multiple = n[:type] == "multiple"
    forms_unique(n, n[:options])
    forms_fail(n, :values, "use value for a single-choice group") if n[:values] && !multiple
    forms_fail(n, :value, "use values for a multiple-choice group") if n[:value] && multiple
    forms_fail(n, :required, "only a single-choice group can be required") if n[:required] && multiple
    forms_member(n, n[:options], n[:value])
    n[:values]&.each { |v| forms_member(n, n[:options], v, :values) }
    forms_fail(n, :icon_only, "every option needs an icon") if n[:icon_only] && !n[:options].all? { |o| o[:icon] }
    chosen = multiple ? n.fetch(:values, []) : [n[:value]]
    fieldset(**attrs(n.except(:name)), class: "bpu-toggle-group", data_bpu_roving: multiple) do
      forms_legend(n)
      div(class: "bpu-toggle-row") do
        n[:options].each do |o|
          forms_toggle({type: multiple ? "checkbox" : "radio", name: n[:name], value: o[:value],
                        checked: chosen.include?(o[:value]), disabled: o[:disabled], required: n[:required]}, o,
                       size: n.fetch(:size, "md"), variant: n.fetch(:variant, "outline"), icon_only: n[:icon_only])
        end
      end
    end
  end

  register :button_group, kind: :action, required: {label: :text, children: {slot: [:action], min: 1}},
    optional: BASE.merge(orientation: %w[horizontal vertical], full: :bool) do |n|
    div(**attrs(n), class: "bpu-button-group", role: "group", aria_label: n[:label],
        data_orientation: n.fetch(:orientation, "horizontal"), data_full: n[:full]) { nodes(n[:children]) }
  end

  register :combobox, kind: :control, required: {label: :text, options: {list: FORM_COMBO_OPTION}},
    optional: FORM_FIELD.merge(value: :text, placeholder: :string, empty: :text, size: FORM_SIZES) do |n|
    forms_unique(n, n[:options])
    forms_member(n, n[:options], n[:value])
    key = n.fetch(:id) { next_id }
    selected = n[:options].find { |o| o[:value] == n[:value] }
    forms_field(n, key) do
      div(class: "bpu-combobox", data_bpu_combobox: true) do
        # The hidden input is the submitted value; the text input only searches and shows the chosen label.
        input(type: "hidden", name: n[:name], value: n[:value].to_s, data_bpu_default: n[:value].to_s, disabled: n[:disabled], autocomplete: "off")
        div(class: "bpu-input") do
          input(**forms_control(n.except(:name), key), type: "text", role: "combobox", value: selected && selected[:label],
                placeholder: n[:placeholder], autocomplete: "off", autocapitalize: "none", spellcheck: "false",
                aria_expanded: "false", aria_controls: part_id(key, "list"), aria_autocomplete: "list", aria_haspopup: "listbox")
          button(type: "button", class: "bpu-combobox-toggle", tabindex: -1, aria_label: ui_t("combobox.show_options", label: n[:label]),
                 disabled: n[:disabled]) { glyph("chevrons-up-down") }
        end
        div(class: "bpu-combobox-pop", popover: "manual") do
          div(id: part_id(key, "list"), role: "listbox", aria_label: n[:label]) do
            index = 0
            n[:options].chunk_while { |a, b| a[:group] == b[:group] }.each do |run|
              items = lambda do
                run.each do |o|
                  index += 1
                  div(id: part_id(key, "option-#{index}"), class: "bpu-combobox-option", role: "option", data_value: o[:value],
                      data_label: o[:label], aria_selected: (o[:value] == n[:value]).to_s, aria_disabled: o[:disabled] ? "true" : nil) do
                    img(src: o[:src], alt: "") if o[:src]
                    glyph(o[:icon]) if o[:icon] && !o[:src]
                    span do
                      plain o[:label]
                      small { plain o[:hint] } if o[:hint]
                    end
                    glyph("check")
                  end
                end
              end
              if run.first[:group]
                heading = part_id(key, "group-#{index}")
                div(role: "group", aria_labelledby: heading) do
                  div(id: heading, class: "bpu-combobox-heading") { plain run.first[:group] }
                  items.call
                end
              else
                items.call
              end
            end
          end
          div(class: "bpu-combobox-empty", role: "status", hidden: true) { plain n.fetch(:empty) { ui_t("combobox.no_matches") } }
        end
      end
    end
  end
end
