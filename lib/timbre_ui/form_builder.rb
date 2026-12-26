# frozen_string_literal: true
require 'action_view'
require 'action_view/helpers'

module Timbre
  class FormBuilder < ActionView::Helpers::FormBuilder
    # Keep Rails' hidden_field (including nested ID tracking) and positional APIs.
    (FORM_CONTROLS - %w[textarea checkbox select hidden_field]).each do |control|
      define_method(control) do |attribute, **props|
        timbre_field(control, attribute, props)
      end
    end

    def select(attribute, *args, **props, &block)
      return super unless args.empty? && !block && props.key?(:options)
      timbre_field('select', attribute, props)
    end

    def textarea(attribute, *args, **props)
      return super if args.any? || native_options?(:textarea, props)
      timbre_field('textarea', attribute, props)
    end

    def checkbox(attribute, *args, **props)
      return super if args.any? || native_options?(:checkbox, props)
      timbre_field('checkbox', attribute, props)
    end

    def submit(label = nil, *args, **props)
      return super if label.is_a?(Hash) || args.any? || native_options?(:button, props)
      label ||= submit_default_value
      if props[:data].is_a?(Hash)
        props[:data] = props[:data].transform_keys { |key| key.to_s.tr('_', '-') }
      end
      timbre({name: 'commit', value: label, variant: :primary}.merge(props, ui: :button, label: label, type: :submit))
    end

    def error_summary(**props)
      timbre(props.merge(ui: :error_summary))
    end

    # Render a whole subtree in this builder's scope without opening another form.
    def timbre(node = nil, scope: nil, **props)
      FormContext.new(self).render(node || props, scope: scope, rails_view: @template)
    end

    private

    def timbre_field(control, attribute, props)
      timbre(props.merge(ui: control, attribute: attribute))
    end

    def native_options?(control, props)
      # Rails accepts arbitrary HTML attributes; only opt back into that escape
      # hatch for conventional Rails options, not misspelled Timbre props.
      (props.keys & %i[class style formnovalidate tabindex]).any? ||
        # Before 1.4 autofocus dispatched to the native Rails helper. Only
        # opt into a wrapped textarea when a Timbre field option is explicit.
        (props.key?(:autofocus) && (control != :textarea || (props.keys & %i[label hint error]).empty?)) ||
        (control == :textarea && props.key?(:cols))
    end
  end
end
