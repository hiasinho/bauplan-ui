# frozen_string_literal: true
# Dependent fields: a real fieldset that conditional.js hides and disables while its source control
# does not match. The server always renders it open, so nothing is out of reach without JavaScript.
module BauplanUI
  CONDITIONAL_BODY = {slot: %i[layout action control content group], min: 1}.freeze
  CONDITIONAL_TOGGLES = %w[checkbox switch toggle].freeze
  CONDITIONAL_VALUES = %w[input field textarea input_group input_otp select native_select slider date_picker hidden_field radio_group].freeze
  # Built-in controls whose id does not name one value the script can read. A radio_group id does:
  # equals compares the value of its selected radio.
  CONDITIONAL_UNSUPPORTED = %w[segments toggle_group multi_select combobox calendar file_upload pagination].freeze

  class View
    # A source outside this tree (ERB, another fragment) cannot be checked here; the script leaves
    # the section open when it is missing or cannot answer the predicate.
    def conditional_source!(n)
      ui = @reserved_ids[n[:source]]
      return unless ui.is_a?(String)
      wrong = n.key?(:checked) ? CONDITIONAL_VALUES : CONDITIONAL_TOGGLES
      return if BauplanUI.registry.fetch(ui)[:kind] == :control && !CONDITIONAL_UNSUPPORTED.include?(ui) && !wrong.include?(ui)
      expected = n.key?(:checked) ? "a checkbox or switch" : "a select, input or radio group"
      BauplanUI.fail_at("conditional.source", "expected the id of #{expected}, got #{ui} #{n[:source].inspect}")
    end

    def conditional_contains?(value, id)
      case value
      when Hash then (value.key?(:ui) && value[:id] == id) || value.each_value.any? { |item| conditional_contains?(item, id) }
      when Array then value.any? { |item| conditional_contains?(item, id) }
      else false
      end
    end
  end

  register :conditional, kind: :group, required: {source: :id, children: CONDITIONAL_BODY},
    optional: BASE.merge(checked: :bool, equals: :string, legend: :text, gap: GAP),
    rules: [{any: %i[checked equals]},
            {when: {checked: true}, exclude: :equals}, {when: {checked: false}, exclude: :equals}] do |n|
    if conditional_contains?(n[:children], n[:source])
      BauplanUI.fail_at("conditional.source", "must be outside the section it controls")
    end
    conditional_source!(n)
    fieldset(**attrs(n), class: "bpu-conditional", data_bpu_source: n[:source],
             data_bpu_checked: n[:checked]&.to_s, data_bpu_equals: n[:equals]) do
      legend { plain n[:legend] } if n[:legend]
      div(class: "bpu-stack", data_gap: n.fetch(:gap, "md")) { nodes(n[:children]) }
    end
  end
end
