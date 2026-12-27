# frozen_string_literal: true
require 'action_view'
require 'action_view/helpers'

module BauplanUI
  class FormBuilder < ActionView::Helpers::FormBuilder
    # Keep Rails' hidden_field (including nested ID tracking) and positional APIs.
    (FORM_CONTROLS - %w[textarea checkbox select hidden_field]).each do |control|
      define_method(control) do |attribute, **props, &block|
        bauplan_ui_field(control, attribute, props, &block)
      end
    end

    def select(attribute, *args, **props, &block)
      if args.empty? && !block && (props.key?(:options) || props.key?("options"))
        return bauplan_ui_field('select', attribute, props)
      end

      # A native option block (or positional choices) is not a bound select.
      # Do not let Rails interpret keywords for the wrapped field as choices/options.
      key = props.keys.find { |k| %w[options label hint error hidden_label placeholder empty label_method value_method unavailable_label].include?(k.to_s) }
      BauplanUI.fail_at("$.#{key}", 'cannot combine BauplanUI select props with Rails choices or a block; use options: for a bound select') if key
      super
    end

    def textarea(attribute, *args, **props)
      BauplanUI.fail_at('$', 'textarea takes no block') if block_given?
      return super if args.any? || native_options?(:textarea, props)
      bauplan_ui_field('textarea', attribute, props)
    end

    def checkbox(attribute, *args, **props)
      BauplanUI.fail_at('$', 'checkbox takes no block') if block_given?
      return super if args.any? || native_options?(:checkbox, props)
      bauplan_ui_field('checkbox', attribute, props)
    end

    def submit(label = nil, *args, **props)
      BauplanUI.fail_at('$', 'submit takes no block; use button for block content') if block_given?
      return super if label.is_a?(Hash) || args.any? || native_options?(:button, props)
      label ||= submit_default_value
      if props[:data].is_a?(Hash)
        props[:data] = props[:data].transform_keys { |key| key.to_s.tr('_', '-') }
      end
      bauplan_ui({name: 'commit', value: label, variant: :primary}.merge(props, ui: :button, label: label, type: :submit))
    end

    def error_summary(**props, &block)
      bauplan_ui(props.merge(ui: :error_summary), &block)
    end

    # Render a whole subtree in this builder's scope without opening another form.
    def bauplan_ui(node = nil, scope: nil, **props, &block)
      BauplanUI.fail_at('$', 'form builder nodes take no block; pass child nodes instead') if block
      BauplanUI.fail_at('$', 'pass a positional node or component keyword props, not both') unless node.nil? || props.empty?
      FormContext.new(self).render(node.nil? ? props : node, scope: scope, rails_view: @template)
    end

    private

    def bauplan_ui_field(control, attribute, props, &block)
      bauplan_ui(props.merge(ui: control, attribute: attribute), &block)
    end

    def native_options?(control, props)
      # Rails accepts arbitrary HTML attributes; only opt back into that escape
      # hatch for conventional Rails options, not misspelled BauplanUI props.
      (props.keys & %i[class style tabindex formmethod formtarget formenctype]).any? ||
        (control == :button && props.key?(:name) && props[:name].nil?) ||
        # Before 1.4 autofocus dispatched to the native Rails helper. Only
        # opt into a wrapped textarea when a BauplanUI field option is explicit.
        (props.key?(:autofocus) && (control != :textarea || (props.keys & %i[label hint error]).empty?)) ||
        (control == :textarea && props.key?(:cols))
    end
  end
end
