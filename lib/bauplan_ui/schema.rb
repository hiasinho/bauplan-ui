# frozen_string_literal: true

module BauplanUI
  def self.schema(component = nil) = Schema.new.export(component&.to_s)

  # Export the authored JSON tree, before expansion and renderer checks.
  class Schema
    def export(component)
      @defs = {}
      @kinds = BauplanUI.registry.keys.group_by { |name| BauplanUI.registry.fetch(name)[:kind] }
      BauplanUI.registry.each { |name, spec| @kinds.fetch(spec[:fits]) << name if spec[:fits] }
      root = component ? node(component) : nodes
      {
        "$schema" => "https://json-schema.org/draft/2020-12/schema",
        "title" => "BauplanUI #{component || 'node'}",
        "$comment" => "Run BauplanUI.validate for recipe expansion, calendar validity, choice membership, row widths, interaction conflicts and renderer checks. Rails model bindings require bauplan_ui_form.",
        "$defs" => @defs
      }.merge(root)
    end

    private

    # Reserve the name before descending. Slots can recurse into themselves.
    def reference(key)
      unless @defs.key?(key)
        @defs[key] = nil
        @defs[key] = yield
      end
      {"$ref" => "#/$defs/#{key}"}
    end

    def nodes(allowed = nil)
      kinds = allowed ? @kinds.keys & allowed : @kinds.keys
      return false if kinds.empty?
      group = kinds == @kinds.keys ? "Nodes" : "Nodes-#{kinds.join('-')}"
      reference(group) do
        {"anyOf" => kinds.map { |kind| kind_schema(kind, group) }}
      end
    end

    def kind_schema(kind, group)
      # Only :children on a layout inherits the surrounding slot's kinds.
      context = group if kind == :layout
      reference(context ? "Layouts-#{group}" : "Kind-#{kind}") do
        names = @kinds.fetch(kind)
        # With anyOf, validators collecting all errors may traverse the same
        # children once per candidate at every depth. Dispatch before descent.
        branches = names.map do |name|
          {"if" => {"required" => ["ui"], "properties" => {"ui" => {"const" => name}}}, "then" => node(name, context)}
        end
        {"type" => "object", "required" => ["ui"], "properties" => {"ui" => {"enum" => names}}, "allOf" => branches}
      end
    end

    def node(name, group = nil)
      spec = BauplanUI.registry.fetch(name) { BauplanUI.unknown("$.ui", name, BauplanUI.registry.keys) }
      key = group && group != "Nodes" ? "#{name}-#{group}" : name
      reference(key) do
        object(spec[:required], spec[:optional], name, group, spec[:rules]).merge(annotations(name, spec))
      end
    end

    # Extensions describe themselves; the shipped schema stays free of catalog prose.
    def annotations(name, spec)
      return {} unless spec[:metadata]
      found = BauplanUI.metadata(name)
      {"description" => found["description"], "examples" => found["example"] && [found["example"]]}.compact
    end

    def object(required, optional, name = nil, group = nil, rules = [], menu_item: false, data_hooks: nil)
      fields = required.merge(optional)
      props = name ? {"ui" => {"const" => name}} : {}
      fields.each do |key, type|
        props[key.to_s] = if group && type == :children
          array({"$ref" => "#/$defs/#{group}"}, 0)
        elsif name && type == :attrs && (space = BauplanUI.attribute_spaces(name)[key])
          attributes(space)
        else
          value(type)
        end
      end
      props["url"] = {"allOf" => [props["url"], {"type" => "string", "pattern" => "^/"}]} if name == "form"
      keys = required.keys.map(&:to_s)
      props["current"]["minimum"] = 1 if name == "form_steps"
      keys.unshift("ui") if name
      schema = {"type" => "object", "properties" => props, "required" => keys, "additionalProperties" => false}
      checks = rules.filter_map { |rule| condition(rule) }
      if name == "text"
        # Empty placeholders are for scripts to populate before showing them.
        props["text"] = {"anyOf" => [value(:inline), {"const" => ""}]}
        checks << {"if" => {"properties" => {"text" => {"const" => ""}}},
                   "then" => {"required" => ["hidden"], "properties" => {"hidden" => {"const" => true},
                     "role" => {"enum" => %w[body muted caption number]}}}}
      end
      checks << interaction(name) if fields[:action] == :action
      if name == "item"
        # A primary hook needs a binding. Only plain GET links accept a raw Turbo frame.
        checks << {"dependentSchemas" => {"primary_data" => condition(any: %i[href action])}}
        hooks = %w[action turbo-method turbo-confirm].to_h { |key| [key, false] }
        checks << {"if" => {"required" => ["href"], "properties" => {"method" => {"const" => "get"}, "frame" => false}},
                   "then" => {"properties" => {"primary_data" => {"type" => "object", "properties" => hooks}}},
                   "else" => {"properties" => {"primary_data" => {"type" => "object", "properties" => hooks.merge("turbo-frame" => false)}}}}
      end
      if data_hooks || menu_item
        props["data"] = attributes(:data)
        props["data"] = {"allOf" => [props["data"], {"type" => "object", "properties" => {"action" => false}}]} if data_hooks == :badge
        checks << interaction(nil) if data_hooks == :link
      end
      if menu_item
        checks << {"if" => {"required" => ["current"], "properties" => {"current" => {"const" => true}}},
                   "then" => {"required" => ["href"], "properties" => {"method" => {"const" => "get"}}}}
        checks << {"dependentSchemas" => {
          "form" => {"properties" => {"action" => false, "href" => false, "dialog" => false, "checked" => false,
            "data" => {"type" => "object", "properties" => %w[action turbo-method turbo-confirm turbo-frame].to_h { |key| [key, false] }}}},
          "dialog" => {"properties" => {"action" => false, "href" => false, "checked" => false,
            "data" => {"type" => "object", "properties" => {"action" => false}}}},
          "checked" => {"properties" => {"href" => false}}
        }}
      end
      items = fields.dig(:items, :list) if fields[:items].is_a?(Hash)
      if items.is_a?(Hash) && (items[:menu_item] || %i[crumb link].include?(items[:data_hooks]))
        props["items"].merge!("minContains" => 0, "maxContains" => 1,
          "contains" => {"type" => "object", "required" => ["current"], "properties" => {"current" => {"const" => true}}})
      end
      schema["allOf"] = checks unless checks.empty?
      schema
    end

    def array(items, min = 1) = {"type" => "array", "items" => items, "minItems" => min}

    def value(type)
      case type
      when Array
        # Enum comparison in BauplanUI.check uses to_s, including numeric columns.
        numbers = type.grep(/\A(?:0|[1-9]\d*)\z/).map(&:to_i)
        {"enum" => type + numbers}
      when Hash
        if (key = %i[integer number].find { |k| type.key?(k) })
          low, high = type.fetch(key)
          {"type" => key.to_s, "minimum" => low, "maximum" => high}
        elsif type[:ruby]
          false # No JSON value can supply a Ruby instance.
        elsif type[:record]
          object(type[:record], type.fetch(:optional, {}), menu_item: type[:menu_item], data_hooks: type[:data_hooks])
        elsif type[:row]
          cells = {list: type[:row]}
          row = object({label: :text, cells: cells}, INTERACTION)
          row["anyOf"] = %w[href action].map { |key| {"properties" => {key => true}, "required" => [key]} }
          {"anyOf" => [value(cells), row]}
        elsif type[:list]
          array(value(type[:list]), type.fetch(:min, 1))
        elsif type[:slot]
          array(nodes(type[:slot]), type.fetch(:min, 0))
        else
          nodes(type.fetch(:node))
        end
      when :inline, :inline_label
        reference(type == :inline ? "Inline" : "InlineLabel") do
          records = type == :inline ? INLINE_RUNS : INLINE_LABEL_RUNS
          runs = records.values.map { |fields| object(fields, {}) }
          parts = array({"anyOf" => [value(:string), *runs]})
          parts["contains"] = {"anyOf" => [value(:text), {"type" => "object"}]}
          {"anyOf" => [value(:text), parts]}
        end
      when :children then array(nodes, 0)
      when :labels then array(value(:text))
      when :choices then {"type" => "object", "minProperties" => 1, "additionalProperties" => value(:text)}
      when :attrs then attributes
      when :icon then reference("Icon") { {"enum" => BauplanUI.icons.keys.sort} }
      when :string, :integer, :number then {"type" => type.to_s}
      when :bool then {"type" => "boolean"}
      else
        reference(type.to_s.capitalize) { {"type" => "string", "pattern" => PATTERNS.fetch(type).source} }
      end
    end

    PATTERNS = {
      text: /[^\x00\t-\r ]/,
      id: /^[^\t-\r ]+$/,
      date: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
      action: /^[a-zA-Z][\w-]*#[a-zA-Z_$][\w$]*$/,
      href: %r{^(?:[?#]|/(?!/)|https://[^/\s\\]+|(?:mailto|tel):[^\s\\])[^\s\\\x00-\x1f]*$},
      src: %r{^(?:/[^/\\]|https://)[^\s]*$}
    }.freeze

    def attributes(namespace = nil)
      reference((namespace || :attrs).to_s.capitalize) do
        names = {"type" => "string", "pattern" => "^[a-z][a-z0-9-]*$"}
        if namespace
          names["not"] = {"anyOf" => [{"enum" => RESERVED.fetch(namespace).dup}, {"pattern" => "^bpu-"}]}
        end
        {"type" => "object", "propertyNames" => names, "additionalProperties" => value(:string)}
      end
    end

    def condition(rule)
      check = {}
      if rule[:any]
        check["anyOf"] = rule[:any].map { |key| {"properties" => {key.to_s => true}, "required" => [key.to_s]} }
      end
      check["required"] = Array(rule[:require]).map(&:to_s) if rule[:require]
      props = Array(check["required"]).to_h { |key| [key, true] }
      Array(rule[:exclude]).each { |key| props[key.to_s] = false }
      props[rule[:opener].to_s] = opener if rule[:opener]
      check["properties"] = props unless props.empty?
      return if check.empty? # :columns and :choice compare values across fields.
      return check unless rule[:when]
      matches = rule[:when].to_h { |key, expected| [key.to_s, {"const" => expected}] }
      {"if" => {"required" => matches.keys, "properties" => matches}, "then" => check}
    end

    def opener
      reference("Opener") do
        # An action recipe can expand to a button. Ruby checks the expanded node.
        button = {"properties" => {"ui" => {"const" => "button"}, "type" => {"const" => "button"},
          "close" => {"const" => false}, "popover_target" => false, "href" => false, "action" => false}}
        options = [button]
        extensions = BauplanUI.registry.filter_map do |name, spec|
          name if spec[:opener] || (spec[:recipe] && spec[:kind] == :action)
        end
        options << {"properties" => {"ui" => {"enum" => extensions}}} unless extensions.empty?
        {"type" => "object", "anyOf" => options}
      end
    end

    def interaction(name)
      reference(%w[button link pagination].include?(name) ? "Interaction-#{name}" : "Interaction") do
        deps = {"params" => ["action"], "method" => ["href"], "rel" => ["href"]}
        navigation = {"frame" => ["href"], "target" => ["href"]}
        deps.merge!(navigation) unless name == "pagination"
        bound = {"type" => {"const" => "button"}, "close" => {"const" => false},
          "data" => {"type" => "object", "properties" => {"action" => false, "turbo-method" => false, "turbo-confirm" => false}}}
        link = bound.merge("action" => false, "pressed" => false)
        link.merge!("name" => false, "form" => false, "value" => false) if name == "button"
        schema = {
          "type" => "object", "dependentRequired" => deps,
          "dependentSchemas" => {"href" => {"properties" => link}, "action" => {"properties" => bound}},
          "if" => {"required" => ["method"], "properties" => {"method" => {"not" => {"const" => "get"}}}},
          "then" => {"properties" => {"href" => {"type" => "string", "pattern" => "^/"}, "target" => false, "rel" => false}},
          "else" => {"properties" => {"confirm" => false}}
        }
        if %w[button link].include?(name)
          # Compound Stimulus descriptors on GET anchors preserve the real destination.
          link["data"] = {"type" => "object", "properties" => {"turbo-method" => false, "turbo-confirm" => false}}
          schema["then"]["properties"]["data"] = bound["data"]
        end
        if name == "button"
          deps["popover_action"] = ["popover_target"]
          schema["dependentSchemas"]["popover_target"] = {"properties" => {
            "type" => {"const" => "button"}, "close" => {"const" => false}, "href" => false, "action" => false,
            "form" => false, "pressed" => false, "name" => false, "value" => false}}
          schema["dependentSchemas"]["formnovalidate"] = {"required" => ["type"], "properties" => {"type" => {"const" => "submit"}}}
          schema["dependentSchemas"]["formaction"] = {"required" => ["type"], "properties" => {
            "type" => {"const" => "submit"}, "formaction" => {"type" => "string", "pattern" => "^/"}}}
        end
        if name == "pagination"
          schema["allOf"] = [{"if" => {"properties" => {"mode" => {"const" => "pages"}}}, "then" => {"dependentRequired" => navigation}}]
        end
        schema
      end
    end
  end
end
