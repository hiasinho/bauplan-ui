# frozen_string_literal: true
require_relative "../bauplan_ui"

module BauplanUI
  # Every issue in a tree: [{code:, severity:, path:, message:, suggestion: (optional)}].
  # Empty exactly when BauplanUI.render accepts the tree. A bad tree is reported, never raised.
  def self.diagnose(node) = Diagnostics.call(node)

  # BauplanUI.normalize stops at the first failure. Here private clones of the module run the same
  # methods but recover wherever they recurse, so messages and rules keep a single source.
  # A failed value becomes BROKEN; checks that depend on it are skipped instead of cascading.
  module Diagnostics
    CODES = %w[unknown_component unknown_property missing_property invalid_value invalid_kind model_binding
               reserved_attribute interaction_conflict rule_violation component_rule recipe_error exception too_deep].freeze
    BROKEN = Object.new.freeze
    INTERACTION_FIELDS = (INTERACTION.keys + %i[type close pressed form formaction value name data mode checked dialog current]).freeze

    def self.call(node)
      stage = BauplanUI.clone
      stage.singleton_class.prepend(Stage)
      collector = BauplanUI.clone
      collector.singleton_class.prepend(Collector)
      collector.collect(node, stage)
    end

    # Runs one part of BauplanUI.normalize: a reduced spec, with field values already checked.
    module Stage
      def run(node, path, name = nil, spec = nil, allowed: nil, recipe: nil)
        previous = [@specs, @expansion, @collector]
        changed = {name => spec} if spec
        @specs = recipe ? BauplanUI.registry.merge(changed) : changed
        @expansion, @collector = "#{path}>#{name}", recipe
        normalize(node, path, allowed: allowed)
      ensure
        @specs, @expansion, @collector = previous
      end

      def normalize(node, path = "$", allowed: nil, form: nil)
        return super unless @collector && path == @expansion
        expanded = @collector.normalize(node, path, allowed: allowed)
        expanded.equal?(BROKEN) ? throw(:broken, BROKEN) : expanded
      end

      def registry = @specs || BauplanUI.registry
      def recipes = BauplanUI.recipes
      def check(value, *, **) = value
      def validate_interaction(*) = nil
    end

    # Overrides the recursion points of BauplanUI.normalize and BauplanUI.check.
    module Collector
      def collect(node, stage)
        @stage, @issues, @missing, @clean = stage, [], {}, []
        normalize(node)
        @clean.each { |tree| attempt("component_rule", "$") { CollectingView.new(tree, self).call } }
        # The renderer has the last word.
        attempt("component_rule", "$") { BauplanUI.render(node) } if @issues.empty?
        @issues.uniq
      rescue SystemStackError
        @issues << {code: "too_deep", severity: "error", path: "$", message: "tree is cyclic or nested too deeply"}
        @issues.uniq
      end

      def attempt(code, path)
        yield
      rescue Invalid => e
        at = e.path.start_with?("$") ? e.path : "#{path}.#{e.path}"
        report(@missing.key?(at) ? "missing_property" : code, at, e.detail)
      rescue StandardError => e
        report("exception", path, "#{e.class}: #{e.message.to_s.scrub.lines.first.to_s.strip}")
      end

      def report(code, path, message, suggestion = nil)
        # BauplanUI.unknown already picked the nearest valid name.
        suggestion ||= message[/\. Try (.+?)\. Allowed: /m, 1]&.then { |name| "Use #{name.inspect}." }
        @issues << {code: code, severity: "error", path: path, message: message, suggestion: suggestion}.compact
        BROKEN
      end

      def normalize(node, path = "$", allowed: nil, form: nil)
        before, mark = @issues.size, @clean.size
        out = inspect_node(node, path, allowed)
        return BROKEN if @issues.size > before || out.equal?(BROKEN)
        # Only the outermost intact trees are rendered, so siblings of a broken node still count.
        @clean.slice!(mark..)
        @clean << out
        out
      end

      def check(value, type, path, form: nil)
        before = @issues.size
        result = attempt("invalid_value", path) do
          if type.is_a?(Hash) && (type.key?(:integer) || type.key?(:number))
            BauplanUI.check(value, type, path) # bounds need the number itself, so do not recover inside
          elsif type.is_a?(Hash) && type[:record] && value.is_a?(Hash) && value.keys.all? { |k| k.respond_to?(:to_sym) }
            fields = type[:record].merge(type.fetch(:optional, {}))
            known, unknown = value.transform_keys(&:to_sym).partition { |k, _| fields.key?(k) }.map(&:to_h)
            unknown.each { |k, v| attempt("unknown_property", path) { super({k => v}, type, path) } }
            (type[:record].keys - known.keys).each { |k| @missing["#{path}.#{k}"] = true }
            super(known, type, path)
          elsif type == :attrs && value.is_a?(Hash) && value.size > 1
            value.map { |k, v| check({k => v}, type, path) }.reduce { |all, pair| pair.equal?(BROKEN) || all.equal?(BROKEN) ? BROKEN : all.merge(pair) }
          else
            super
          end
        end
        @issues.size > before ? BROKEN : result
      end

      def bound?(node) = node.equal?(BROKEN) || super

      # Report each independent conflict: set the offending field aside and ask again.
      def validate_interaction(node, path, menu_item: false)
        return if node.values_at(*INTERACTION_FIELDS).any? { |v| v.equal?(BROKEN) }
        node = node.dup
        if node[:ui] == "item"
          node.delete(:primary_data) if node[:primary_data].equal?(BROKEN)
          # An invalid slot makes the action's position unknown. Skip same-element
          # collision checks but still check the hook against its binding.
          if node.values_at(:leading, :badge, :description, :trailing).include?(BROKEN)
            node[:disabled] = true
          end
        end
        loop do
          before = @issues.size
          attempt("interaction_conflict", path) { super(node, path, menu_item: menu_item) }
          break if @issues.size == before
          key, attribute = @issues.last[:path].delete_prefix("#{path}.").split(".", 2)
          key = key.to_sym
          break if %i[href action].include?(key) || !node.key?(key)
          if attribute
            node[key] = node[key].except(attribute)
          else
            node.delete(key)
            node.delete(:confirm) if key == :method
          end
        end
      end

      private

      def inspect_node(node, path, allowed)
        source = node.is_a?(Hash) ? node.to_h { |k, v| [k.respond_to?(:to_sym) ? k.to_sym : k, v] } : node
        name = source.is_a?(Hash) ? source[:ui].to_s : ""
        spec = BauplanUI.registry[name]
        return reject_node(source, path) unless spec

        before = @issues.size
        required, props = spec[:required], spec[:required].merge(spec[:optional])
        loose = {kind: spec[:kind], fits: spec[:fits], required: {}, optional: props, rules: []}
        stage = ->(code, values, changes = {}, **options) do
          attempt(code, path) { @stage.run({ui: name}.merge(values), path, name, loose.merge(changes), **options) }
        end

        bad_keys = source.reject { |k, _| k.is_a?(Symbol) }
        return stage.call("invalid_value", bad_keys) unless bad_keys.empty?
        if source.key?(:attribute) && FORM_CONTROLS.include?(name)
          # Rails infers the other props, so judging them here would only mislead.
          return binding_issue(path) { @stage.run({ui: name, attribute: nil}, path, name, loose) }
        end

        misplaced = stage.call("invalid_kind", {}, allowed: allowed).equal?(BROKEN)
        (source.keys - props.keys - [:ui]).each { |k| stage.call("unknown_property", {k => nil}) }
        (required.keys - source.keys).each do |k|
          missing = {required: {k => required[k]}}
          if name == "error_summary" && k == :errors # a model supplies these inside bauplan_ui_form
            binding_issue(path) { @stage.run({ui: name}, path, name, loose.merge(missing)) }
          else
            stage.call("missing_property", {}, missing)
          end
        end

        out = {}
        props.each do |k, type|
          if source.key?(k)
            out[k] = check(source[k], prop_type(name, source, k, type, misplaced ? nil : allowed), "#{path}.#{k}")
          elsif required.key?(k)
            out[k] = BROKEN
          end
        end
        spaces = attribute_spaces(name).keys
        spaces.each do |space|
          next unless out[space].is_a?(Hash)
          out[space].each { |k, v| stage.call("reserved_attribute", {space => {k => v}}) }
        end
        validate_interaction(out.merge(ui: name), path) if props[:action] == :action
        spec[:rules].each { |rule| check_rule(rule, out, stage, path, spaces) }
        return BROKEN if @issues.size > before
        return stage.call("rule_violation", out) unless spec[:recipe]
        # Expansion re-checks the authored children in their final place.
        catch(:broken) { stage.call("recipe_error", out, {recipe: true}, allowed: allowed, recipe: self) }
      end

      # Not a registered component: malformed, misspelled, or Rails-only fields_for.
      def reject_node(source, path)
        code = if !source.is_a?(Hash) then "invalid_value"
               elsif !source.key?(:ui) then "missing_property"
               elsif source[:ui].to_s == "fields_for" then "model_binding"
               else "unknown_component"
               end
        return binding_issue(path) { @stage.run(source, path) } if code == "model_binding"
        attempt(code, path) { @stage.run(source, path) }
      end

      def binding_issue(path)
        yield
      rescue Invalid => e
        report("model_binding", e.path, e.detail, "Render with bauplan_ui_form(tree, model: record) in a Rails view test, or supply resolved props (name, value, errors) to check without a model.")
      end

      # One requirement at a time, skipping those that read a missing or broken field.
      def check_rule(rule, out, stage, path, spaces)
        parts = %i[require exclude].flat_map { |verb| Array(rule[verb]).map { |k| [rule.slice(:when).merge(verb => k), [k]] } }
        rest = rule.except(:require, :exclude)
        parts << [rest, [*rest[:any], *rest.values_at(:opener, :columns, :choice), (:headers if rest[:columns]), (:options if rest[:choice])]] unless (rest.keys - [:when]).empty?
        # Attribute maps have their own stage; here they would only mask the rule.
        usable = out.except(*spaces).reject { |_, v| v.equal?(BROKEN) }
        parts.each do |part, reads|
          next if [*rule[:when]&.keys, *reads].any? { |k| out[k].equal?(BROKEN) }
          values = usable
          loop do
            before = @issues.size
            stage.call("rule_violation", values, {rules: [part]})
            row = @issues.last[:path][/\[(\d+)\]\z/, 1] if part[:columns] && @issues.size > before
            break unless row
            # Set the uneven row aside and look for the next one.
            rows = values[part[:columns]].dup
            rows[row.to_i] = values[:headers]
            values = values.merge(part[:columns] => rows)
          end
        end
      end
    end

    # Renderer rules raise from draw_*; carry on with the siblings.
    class CollectingView < View
      def initialize(node, collector)
        super(node)
        @collector, @origin = collector, "$"
      end

      def draw(node)
        outer = @origin
        @origin = node.instance_variable_get(:@bauplan_ui_path) || outer
        @collector.attempt("component_rule", @origin) do
          super
        rescue Invalid => e
          # A few renderers name their own node "$" instead of its place in the tree.
          raise if e.path.start_with?(@origin)
          raise Invalid.new(@origin + e.path.delete_prefix("$"), e.detail)
        end
      ensure
        @origin = outer
      end
    end
  end
end
