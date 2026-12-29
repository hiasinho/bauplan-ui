# frozen_string_literal: true

module BauplanUI
  # Compact discovery adds runtime details, not a second schema. The landing
  # elements below are renderer choices that cannot be inferred from prop types.
  module Constraints
    TARGETS = {
      input: %w[input field input_group input_otp checkbox switch slider toggle file_upload hidden_field],
      select: %w[select native_select],
      textarea: %w[textarea],
      fieldset: %w[fieldset segments radio_group multi_select toggle_group],
      search_input: %w[combobox],
      calendar_group: %w[calendar],
      navigation: %w[pagination segment_nav breadcrumb],
      button_or_link: %w[button link],
      overlay_wrapper: %w[dialog alert_dialog drawer sheet popover hover_card tooltip dropdown_menu context_menu command toast],
      sidebar_shell: %w[sidebar app_shell]
    }.each_with_object({}) do |(target, names), map|
      names.each { |name| map[name] = target }
    end.freeze

    TURBO_PROPS = %i[method confirm frame].to_h { |key| ["turbo-#{key}", key] }.freeze

    module_function

    def describe(name, spec)
      props = spec[:required].merge(spec[:optional])
      spaces = BauplanUI.attribute_spaces(name)
      paths, action_conflicts, turbo_conflicts, additional_keys = attribute_paths(spec, spaces)
      hints = {}
      unless paths.empty?
        hints[:reserved] = paths.to_h do |space, locations|
          [space, {keys: RESERVED.fetch(space).dup, prefix: "bpu-", paths: locations}]
        end
        hints[:reserved][:data][:additional_keys] = additional_keys unless additional_keys.empty?
        if name == "button" && hints[:reserved][:aria]
          replacements = {label: :accessible_label, describedby: :described_by}.select { |_, prop| props.key?(prop) }
          hints[:reserved][:aria][:use_props] = replacements unless replacements.empty?
        end
      end
      if %w[button link].include?(name)
        action_conflicts.fetch("$.data.action").delete("$.href")
        hints[:data_action_exception] = "GET href accepts data.action for ordered Stimulus handlers. A non-GET method conflicts with data.action."
      end
      hints[:data_action_conflicts] = action_conflicts unless action_conflicts.empty?
      hints[:data_turbo_conflicts] = turbo_conflicts unless turbo_conflicts.empty?
      targets = attribute_targets(name, spec, props)
      targets[:dialog_data] = :dialog if props[:dialog_data] == :attrs && spaces.key?(:dialog_data)
      targets[:popover_data] = :popover if spaces.key?(:popover_data)
      targets[:panel_data] = :details if spaces.key?(:panel_data)
      hints[:attribute_targets] = targets unless targets.empty?
      hints[:popover_target] = "Native button only, not a component trigger. popover_action requires popover_target." if name == "button"
      if name == "item"
        hints[:primary_data] = {
          requires_any: %i[href action],
          primary_is_root_unless: {disabled: true, badge: :present, leading: :present, trailing: :nonempty, description: :has_inline_link},
          rejects_shared_keys_with_data: :when_primary_is_root
        }
      end
      # Only these renderers call forms_unique; project option lists need not.
      if %w[native_select combobox radio_group toggle_group multi_select].include?(name)
        hints[:options] = {unique_by: :value, aliases: "Different labels cannot share a value. Combine aliases in one option or submit distinct values and map them in the app."}
      end
      rails = {}
      rails[:binding] = {property: FORM_CONTRACT.fetch(:property), replaces: :name} if FORM_CONTROLS.include?(name)
      rails[:model_errors] = "In a bound form: #{FORM_CONTRACT.fetch(:error_summary)}" if name == "error_summary"
      if UNAVAILABLE_LABEL_CONTROLS.include?(name)
        rails[:unavailable_label] = FORM_CONTRACT.dig(:options, :unavailable_label)
      elsif name == "form_steps"
        rails[:workflow] = "Place inside one form. Steps share one submission; actions are shown on the final step. Use guide workflows for draft handoff."
      elsif name == "error_summary"
        rails[:rejection_focus] = "For a foreground Turbo 422, set focus: true inside a stable-id form with data: {focus_errors: true}. Not for autosave."
      end
      if (slot = RAILS_BODIES[name])
        rails[:body_slot] = slot
        rails[:body_excludes] = {dividers: true} if name == "stack"
      end
      hints[:rails] = rails unless rails.empty?
      hints
    end

    def attribute_targets(name, spec, props)
      if name == "date_picker"
        return {id: :start_date_input, data: :picker_wrapper}
      end
      if name == "item"
        return {id: :item_root, data: :item_root, primary_data: :primary_action}
      end

      target = TARGETS[name] || (:button if spec[:opener]) || (:expanded_node if spec[:recipe])
      return {} unless target
      BASE.slice(:id, :data).filter_map { |key, type| [key, target] if props[key] == type }.to_h
    end

    def attribute_paths(spec, spaces)
      reserved = {}
      conflicts = {}
      turbo = {}
      additional_keys = {}
      each_record(spec) do |record, props, path|
        spaces.each do |prop, space|
          next unless props[prop] == :attrs
          next unless path == "$" || (prop == :data && (record[:menu_item] || record[:data_hooks]))
          (reserved[space] ||= []) << "#{path}.#{prop}"
          additional_keys["#{path}.data"] = ["action"] if prop == :data && record[:data_hooks] == :badge
        end
        next unless props[:action] == :action || record[:data_hooks] == :link
        bindings = props.keys & %i[href action]
        keys = record[:menu_item] ? bindings + (props.keys & %i[dialog form]) : bindings
        namespaces = [:data]
        namespaces << :primary_data if path == "$" && spaces[:primary_data] == :data
        namespaces.each do |namespace|
          next unless props[namespace] == :attrs
          turbo["#{path}.#{namespace}"] = turbo_rule(props, keys - [:dialog])
          conflicts["#{path}.#{namespace}.action"] = keys.map { |key| "#{path}.#{key}" }
        end
      end
      [reserved, conflicts, turbo, additional_keys]
    end

    def turbo_rule(props, bindings)
      rule = {with: bindings, keys: TURBO_PROPS.keys}
      if bindings.include?(:href)
        replacements = TURBO_PROPS.select { |_, prop| props.key?(prop) }
        rule[:use_props] = replacements unless replacements.empty?
        rule[:except] = "turbo-frame on a GET href without frame"
      end
      rule
    end

    # Walk records belonging to this node, never slots or child nodes. The
    # latter have their own compact contracts and validation boundaries.
    def each_record(spec, path = "$", &block)
      props = (spec[:record] || spec[:required] || {}).merge(spec.fetch(:optional, {}))
      yield spec, props, path
      props.each do |key, type|
        field = "#{path}.#{key}"
        while type.is_a?(Hash) && type.key?(:list)
          field += "[]"
          type = type[:list]
        end
        each_record(type, field, &block) if type.is_a?(Hash) && type[:record]
      end
    end
  end
  private_constant :Constraints
end
