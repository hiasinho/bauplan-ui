# frozen_string_literal: true
require "json"
require "date"
require "securerandom"
require "phlex"
require "did_you_mean"

module BauplanUI
  VERSION = "2.10.0"
  autoload :FormBuilder, File.join(__dir__, "bauplan_ui/form_builder")
  autoload :FormBinding, File.join(__dir__, "bauplan_ui/form_binding")
  autoload :FormUploads, File.join(__dir__, "bauplan_ui/form_uploads")
  ICONS = JSON.parse(File.read(File.join(__dir__, "bauplan_ui/icons.json"))).freeze
  RESERVED = {data: %w[ui ratio variant size square full tone error kind role gap align justify columns density theme state bpu], aria: %w[busy invalid describedby label hidden pressed]}.freeze
  # Maps component props to the attribute namespace on the receiving element.
  ATTRIBUTE_SPACES = {data: :data, aria: :aria}.freeze
  MODAL_SPACES = ATTRIBUTE_SPACES.merge(dialog_data: :data).freeze
  ITEM_SPACES = ATTRIBUTE_SPACES.merge(primary_data: :data).freeze
  FLYOUT_SPACES = ATTRIBUTE_SPACES.merge(popover_data: :data).freeze
  DOCK_SPACES = ATTRIBUTE_SPACES.merge(panel_data: :data).freeze
  def self.attribute_spaces(name)
    return FLYOUT_SPACES if %w[popover dropdown_menu context_menu].include?(name)
    return DOCK_SPACES if name == "dock"
    return ITEM_SPACES if name == "item"
    %w[dialog sheet drawer].include?(name) ? MODAL_SPACES : ATTRIBUTE_SPACES
  end

  ENHANCED = %w[alert alert_dialog drawer sheet dropdown_menu context_menu popover hover_card
    tooltip toast menubar command calendar date_picker data_table resizable carousel tabs sidebar app_shell dock popover_panel
    combobox input_otp dialog questionnaire code_block navigation_menu slider message_scroller
    chart textarea input_group multi_select file_upload error_summary conditional form_steps].freeze
  ROOT = File.expand_path("..", __dir__)
  class Invalid < ArgumentError
    attr_reader :path, :detail
    def initialize(path, detail = nil)
      @path, @detail = detail ? [path, detail] : ["$", path]
      super("#{@path}: #{@detail}")
    end
  end

  def self.distribution_assets
    {"bauplan-ui.css" => asset("css"), "bauplan-ui.js" => asset("js"),
     "theme.js" => File.binread(File.join(ROOT, "assets/theme.js"))}
  end

  def self.asset(kind)
    raise ArgumentError, "expected css or js" unless %w[css js].include?(kind)
    paths = (kind == "css" ? %w[bauplan-ui.css patterns.css] : %w[bauplan-ui.js]).map { |file| File.join(ROOT,"assets",file) }
    paths += Dir[File.join(ROOT,"assets/modules/*.#{kind}")].sort
    parts = paths.map { |file| File.read(file) }
    parts << ComponentTokens.css if kind == "css"
    parts.join(kind == "js" ? "\n;\n" : "\n")
  end

  class << self
    def registry = (@registry ||= {})
    def recipes = (@recipes ||= {})
    def register(name, kind:, fits: nil, required: {}, optional: {}, rules: [], description: nil, example: nil, &block)
      raise ArgumentError, "use a snake_case name" unless /\A[a-z][a-z0-9_]*\z/.match?(name.to_s)
      raise ArgumentError, "duplicate #{name}" if registry.key?(name.to_s)
      keys = required.keys + optional.keys
      unless keys.all?(Symbol) && keys.uniq == keys && !keys.include?(:ui)
        raise ArgumentError, "#{name} props must have distinct symbol keys other than ui"
      end
      required.merge(optional).slice(*BASE.keys).each do |key, type|
        raise ArgumentError, "#{name}.#{key} must use #{BASE[key]}" unless type == BASE[key]
      end
      unless description.nil? || description.is_a?(String) && !description.strip.empty?
        raise ArgumentError, "#{name} description must be nonblank text"
      end
      ProjectLeaf.check!(kind, fits, required, optional, example, renderer: !block.nil?)
      # A JSON copy: the same shape as catalog examples, detached from the caller.
      example &&= JSON.parse(JSON.generate(example))
      unless example.nil? || example.is_a?(Hash) && example["ui"] == name.to_s
        raise ArgumentError, "#{name} example must be a node with ui: #{name}"
      end
      registry[name.to_s] = {kind: kind, required: required, optional: optional, rules: rules}
      registry[name.to_s][:fits] = fits if fits
      own = {"description" => description&.dup, "example" => example}.compact
      registry[name.to_s][:metadata] = own unless own.empty?
      View.define_method("draw_#{name}", &block) if block
    end

    # Recipes always return an ordinary tree, so slots and props are checked twice:
    # once at the extension boundary and again against the building blocks.
    def compose(name, kind:, required: {}, optional: {}, slots: {}, required_slots: {}, rules: [], description: nil, example: nil, &recipe)
      raise ArgumentError, "recipe required" unless recipe
      keys = required.keys + optional.keys + slots.keys + required_slots.keys + BASE.keys + [:ui]
      raise ArgumentError, "overlapping slots or props" unless keys.uniq == keys
      fields = slots.transform_values { |kinds| {slot: kinds} }
      required_fields = required_slots.transform_values { |kinds| {slot: kinds, min: 1} }
      register(name, kind: kind, required: required.merge(required_fields), optional: BASE.merge(optional).merge(fields), rules: rules,
        description: description, example: example)
      recipes[name.to_s] = recipe
      registry[name.to_s][:recipe] = true
    end

    def catalog
      @catalog ||= Dir[File.join(ROOT,"catalog/*.json")].sort.reduce({}) do |all, file|
        all.merge(JSON.parse(File.read(file))) { |key| raise "duplicate catalog entry: #{key}" }
      end
    end

    # Shipped nodes are described by the catalog, extensions by register/compose.
    # An extension's example is checked when read, after everything it uses has loaded.
    def metadata(name, check: true, strict: false)
      own = registry.fetch(name)[:metadata]
      return catalog.fetch(name, {}).slice("description", "notes", "example", "defaults", "behavior", "adaptive") unless own
      copy = JSON.parse(JSON.generate(own))
      check_example(name, copy["example"]) if check && copy["example"]
      copy
    rescue Invalid => error
      # An application-only renderer must not make unrelated nodes undiscoverable.
      raise if strict
      copy.except("example").merge("example_error" => error.message)
    end

    # A runnable tree for one node; the caller owns the returned copy.
    def example(name)
      name = name.to_s
      unknown("$.ui", name, registry.keys) unless registry.key?(name)
      tree = metadata(name, strict: true)["example"] || fail_at("$.ui", "#{name} has no example; pass example: to register or compose")
      JSON.parse(JSON.generate(tree))
    end

    def summaries
      registry.to_h { |name, spec| [name, {kind: spec[:kind], fits: spec[:fits], summary: metadata(name, check: false)["description"]}.compact] }
    end

    private def check_example(name, tree)
      validate(tree)
    rescue Invalid => e
      fail_at(e.path, "in the #{name} example: #{e.detail}")
    rescue StandardError => e
      fail_at("$", "in the #{name} example: #{e.class}: #{e.message.lines.first.to_s.strip}")
    end

    # compact: one node's entry and name, without the shared reference sections.
    def contract(component = nil, compact: false)
      component = component&.to_s
      fail_at("$", "a compact contract needs a node name") if compact && !component
      selected = component ? {component => registry.fetch(component) { unknown("$.ui", component, registry.keys) }} : registry
      definitions = selected.to_h do |name, spec|
        entry = ProjectLeaf.describe(spec.except(:metadata)).merge(enhanced: ENHANCED.include?(name), interactions: interaction_paths(spec))
        [name, entry.merge(metadata(name))]
      end
      if compact
        entry = {name: component, **definitions[component].transform_keys(&:to_sym)}
        hints = Constraints.describe(component, selected.fetch(component))
        entry[:constraints] = hints unless hints.empty?
        return entry
      end
      {version: VERSION, form_binding: FORM_CONTRACT, interaction: ACTION_CONTRACT, events: EVENTS, theme: theme_contract, component_tokens: component_tokens, discriminator: "ui", reserved: RESERVED, icons: icons.keys.sort, components: definitions,
       types: {integer: "integer, optionally bounded by [min, max]", href: "site-local path, ?query, #fragment, HTTPS, mailto or tel URL",
               action: "Stimulus controller#method (click)", row: "array of cells or interaction record with label and cells",
               date: "valid ISO 8601 date (YYYY-MM-DD)", list: "array with elements matching list; minimum length 1 unless min: 0", record: "object with exactly the specified fields",
               number: "finite number", labels: "nonempty array of strings", text: "nonblank string", string: "string", bool: "true or false",
               inline: "nonblank text or a nonempty array of strings and {strong: text}, {em: text} or {label: inline_label, href: href} runs with visible content",
               inline_label: "nonblank text or a nonempty array of literal strings, {strong: text} or {em: text} runs with visible content; no links",
               id: "HTML id, no whitespace", icon: "one of icons", attrs: "map of lowercase dashed names to strings",
               choices: "nonempty map of value => visible label", children: "array of UI nodes",
               ruby: "Ruby renderer only: an instance of the named class, never JSON", fits: "additional supported slot kind",
               slot: "array of nodes restricted to the listed kinds", node: "one node restricted to the listed kinds",
               src: "root-relative or HTTPS asset URL"}}
    end

    def fail_at(path, message) = raise(Invalid.new(path, message))

    # A misplaced model or collection must not end up in a validation report.
    def diagnostic_value(value)
      case value
      when String, Symbol, Integer, Float, NilClass, TrueClass, FalseClass then value.inspect
      else value.class.to_s
      end
    end

    def unknown(path, name, valid)
      keys = valid.map(&:to_s)
      hint = DidYouMean::SpellChecker.new(dictionary: keys).correct(name.to_s).first if name.is_a?(String) || name.is_a?(Symbol)
      fail_at(path, "unexpected #{diagnostic_value(name)}. #{hint ? "Try #{hint}. " : ""}Allowed: #{keys.join(', ')}")
    end

    # Cross-field invariants in native renderers run for validation as well as output.
    def validate(node = nil, path = "$", allowed: nil, **props)
      normalized = normalize(node.nil? ? props : node, path, allowed: allowed)
      View.new(normalized).call
      normalized
    end

    # The collector and normalizer must apply the same contextual types.
    def prop_type(name, source, key, type, allowed)
      if type == :children && allowed && registry.fetch(name)[:kind] == :layout
        return {slot: allowed}
      end
      if name == "text" && key == :text
        placeholder = source[:hidden] == true && source[:text] == "" && !%w[title heading].include?(source[:role].to_s)
        return :string if placeholder
      end
      type
    end

    def normalize(node, path = "$", allowed: nil, form: nil)
      fail_at(path, "expected object with ui") unless node.is_a?(Hash)
      fail_at(path, "keys must be names") unless node.keys.all? { |k| k.respond_to?(:to_sym) }
      h = node.transform_keys(&:to_sym)
      unless h[:ui].nil? || h[:ui].is_a?(String) || h[:ui].is_a?(Symbol)
        fail_at("#{path}.ui", "expected a component name, got #{h[:ui].class}")
      end
      if form
        fail_at(path, "forms cannot be nested") if h[:ui].to_s == "form"
        return form.nested(h, path, allowed) if h[:ui].to_s == "fields_for"
        h = form.bind(h, path)
        return nil unless h # A model summary with no errors has no markup.
      elsif (h.key?(:attribute) && FORM_CONTROLS.include?(h[:ui].to_s)) || h[:ui].to_s == "fields_for"
        fail_at(path, "model bindings require bauplan_ui_form(model: ...) or BauplanUI::FormBuilder")
      end
      name = h[:ui].to_s
      spec = registry.fetch(name) { unknown("#{path}.ui", name, registry.keys) }
      if allowed && !allowed.include?(spec[:kind]) && !(spec[:fits] && allowed.include?(spec[:fits]))
        fail_at(path, "#{name} not allowed. Expected kind: #{allowed.join(', ')}")
      end
      props = spec[:required].merge(spec[:optional])
      (h.keys - props.keys - [:ui]).each { |k| unknown("#{path}.#{k}", k, props.keys) }
      spec[:required].each_key { |k| fail_at("#{path}.#{k}", "required for #{name}") unless h.key?(k) }
      out = {ui: name}
      props.each do |k, type|
        next unless h.key?(k)
        out[k] = check(h[k], prop_type(name, h, k, type, allowed), "#{path}.#{k}", form: form)
      end
      attribute_spaces(name).each do |namespace, space|
        out[namespace]&.each_key do |k|
          if RESERVED.fetch(space).include?(k) || k.start_with?("bpu-")
            fail_at("#{path}.#{namespace}.#{k}", "reserved by BauplanUI; use a component prop instead")
          end
        end
      end
      validate_interaction(out, path) if props[:action] == :action
      spec[:rules].each do |rule|
        next if rule[:when] && !rule[:when].all? { |key, value| out[key] == value }
        if (alternatives = rule[:any]) && alternatives.none? { |key| out.key?(key) }
          fail_at("#{path}.#{alternatives.first}", "provide #{alternatives.join(' or ')} for #{name}")
        end
        Array(rule[:require]).each { |k| fail_at("#{path}.#{k}", "required when #{rule[:when]}") unless out.key?(k) }
        Array(rule[:exclude]).each { |k| fail_at("#{path}.#{k}", "incompatible with #{rule[:when]}") if out.key?(k) }
        if (key = rule[:opener]) && out.key?(key)
          trigger = out.fetch(key)
          unless BauplanUI.registry.dig(trigger[:ui], :opener) ||
                 (trigger[:ui] == "button" && trigger.fetch(:type, "button") == "button" && !trigger[:close] && !trigger[:popover_target] && !bound?(trigger))
            fail_at("#{path}.#{key}", "expected a non-submitting button without close")
          end
        end
        if (key = rule[:columns])
          out.fetch(key, []).each_with_index do |row, i|
            fail_at("#{path}.#{key}[#{i}]", "expected #{out[:headers].length} cells") unless (row.is_a?(Hash) ? row[:cells] : row).length == out[:headers].length
          end
        end
        if (key = rule[:choice]) && out.key?(key) && !out[:options].key?(out[key])
          unknown("#{path}.#{key}", out[key], out[:options].keys)
        end
      end
      out.instance_variable_set(:@bauplan_ui_path, path)
      return out unless spec[:recipe]
      fail_at(path, "recipe expansion exceeds 24 levels") if path.count(">") >= 24
      root = recipes.fetch(name).call(out.except(:ui, *BASE.keys))
      fail_at(path, "#{name} must return a node") unless root.is_a?(Hash)
      root = root.transform_keys(&:to_sym)
      out.slice(*BASE.keys).each do |key, value|
        if key == :id
          fail_at("#{path}.id", "recipe already owns id") if root.key?(:id)
          root[key] = value
        else
          root[key] = root.fetch(key, {}).transform_keys(&:to_s).merge(value) do |k, _, _|
            fail_at("#{path}.#{key}.#{k}", "attribute already owned by recipe")
          end
        end
      end
      normalize(root, "#{path}>#{name}", allowed: allowed, form: form).tap do |node|
        fail_at(path, "#{name} must return kind #{spec[:kind]}") unless node && registry.fetch(node[:ui]).values_at(:kind, :fits).include?(spec[:kind])
      end
    end

    def check(v, type, path, form: nil)
      return check_inline(v, path) if type == :inline
      return check_inline(v, path, links: false) if type == :inline_label
      if type.is_a?(Hash) && type[:ruby]
        return v if type[:ruby] === v
        message = "expected a Ruby instance of #{type[:ruby].name}"
        if v.class.name == type[:ruby].name
          message += "; class reloaded after registration. Use a non-reloadable class and restart"
        end
        fail_at(path, message)
      end
      if type.is_a?(Hash) && (key = %i[integer number].find { |k| type.key?(k) })
        check(v, key, path)
        lo, hi = type.fetch(key)
        fail_at(path, "expected #{key} from #{lo} to #{hi}") unless v.between?(lo,hi)
        return v
      end
      if type.is_a?(Array)
        unknown(path, v, type) unless type.include?(v.to_s)
        return v.to_s
      end
      if type.is_a?(Hash) && type[:row]
        cells = {list: type[:row]}
        return check(v, cells, path, form: form) if v.is_a?(Array)
        row = check(v, {record: {label: :text, cells: cells}, optional: INTERACTION}, path, form: form)
        fail_at(path, "row record requires href or action") unless bound?(row)
        return row
      end
      if type.is_a?(Hash) && type[:list]
        fail_at(path, "expected list") unless v.is_a?(Array)
        minimum = type.fetch(:min, 1)
        if v.length < minimum
          fail_at(path, minimum == 1 ? "expected nonempty list" : "expected at least #{minimum} items")
        end
        return v.each_with_index.map { |item, i| check(item, type[:list], "#{path}[#{i}]", form: form) }
      end
      if type.is_a?(Hash) && type[:record]
        fail_at(path, "expected record") unless v.is_a?(Hash)
        fail_at(path, "record keys must be names") unless v.keys.all? { |key| key.respond_to?(:to_sym) }
        h = v.transform_keys(&:to_sym)
        fields = type[:record].merge(type.fetch(:optional, {}))
        (h.keys - fields.keys).each { |k| unknown("#{path}.#{k}", k, fields.keys) }
        record = fields.each_with_object({}) do |(k,t), result|
          next if !h.key?(k) && !type[:record].key?(k)
          result[k] = check(h[k], t, "#{path}.#{k}", form: form)
        end
        if type[:data_hooks] && record[:data].is_a?(Hash)
          record[:data].each_key do |key|
            if RESERVED[:data].include?(key) || key.start_with?("bpu-") || (type[:data_hooks] == :badge && key == "action")
              fail_at("#{path}.data.#{key}", "reserved on this element")
            end
          end
        end
        if fields[:action] == :action || type[:data_hooks] == :link
          validate_interaction(record, path, menu_item: type[:menu_item])
        end
        return record
      end
      if type.is_a?(Hash) && type[:node]
        return normalize(v, path, allowed: type[:node], form: form) || fail_at(path, "required node cannot be empty")
      end
      if type == :children || type.is_a?(Hash) && type[:slot]
        fail_at(path, "expected array") unless v.is_a?(Array)
        allowed = type[:slot] if type.is_a?(Hash)
        # Constrain the authored template. An empty association or a clean model
        # can legitimately produce zero visible children from a nonempty slot.
        # A recipe may forward a previously checked Rails slot on its second
        # validation pass. Keep the template count on that array, not globally.
        count = form && v.is_a?(TemplateSlot) ? v.template_count : v.length
        fail_at(path, "expected at least #{type[:min]} node(s)") if type.is_a?(Hash) && count < type.fetch(:min, 0)
        children = v.each_with_index.filter_map { |child, i| normalize(child, "#{path}[#{i}]", allowed: allowed, form: form) }
        return form && count > children.size ? TemplateSlot.new(children, count) : children
      end
      ok = case type
      when :integer then v.is_a?(Integer)
      when :date
        v.is_a?(String) && v.match?(/\A\d{4}-\d{2}-\d{2}\z/) && Date.valid_date?(*v.split("-").map(&:to_i))
      when :action then v.is_a?(String) && v.match?(/\A[a-zA-Z][\w-]*#[a-zA-Z_$][\w$]*\z/)
      when :href then v.is_a?(String) && v.match?(%r{\A(?:[?#]|/(?!/)|https://[^/\s\\]+|(?:mailto|tel):[^\s\\])[^\s\\\x00-\x1f]*\z}) && !v.match?(/[\p{Z}\uFEFF]/)
      when :number then (v.is_a?(Integer) || v.is_a?(Float)) && v.finite?
      when :labels then return check(v, {list: :text}, path)
      when :text then v.is_a?(String) && !v.strip.empty?
      when :id then v.is_a?(String) && v.match?(/\A[^\s]+\z/)
      when :string then v.is_a?(String)
      when :bool then v == true || v == false
      when :icon then return check(v, icons.keys, path)
      when :src then v.is_a?(String) && v.match?(%r{\A(?:/[^/\\]|https://)[^\s]*\z})
      when :attrs, :choices
        if v.is_a?(Hash) && (type == :attrs || !v.empty?)
          return v.each_with_object({}) do |(k, value), result|
            key = k.to_s
            if type == :attrs && !key.match?(/\A[a-z][a-z0-9-]*\z/)
              fail_at(path, "invalid attribute #{key.inspect}")
            end
            fail_at("#{path}.#{key}", "duplicate attribute") if type == :attrs && result.key?(key)
            result[key] = check(value, type == :attrs ? :string : :text, "#{path}.#{key}")
          end
        end
      end
      fail_at(path, "expected #{type}, got #{diagnostic_value(v)}") unless ok
      v
    end

    def render(node = nil, scope: "root", **props)
      View.new(normalize(node.nil? ? props : node), scope: scope).call
    end
  end

  module Helper
    # Let Rails produce the route, method override, Turbo options and authenticity field.
    def bauplan_ui_form(node, scope: nil, form_scope: nil, **form_options, &block)
      BauplanUI.fail_at("$", "bauplan_ui_form takes no block; pass child nodes or use form_with") if block
      form_with(scope: form_scope, **form_options) do |builder|
        html = FormContext.new(builder).render(node, scope: scope, rails_view: self)
        # Custom Phlex leaves may render native file inputs outside the registry's
        # built-in controls. Preserve the explicit Rails option and v1.1 fallback.
        builder.multipart = form_options.fetch(:multipart) { builder.multipart? || html.include?('type="file"') }
        html
      end
    end

    # A block fills the default slot of the nodes in RAILS_BODIES with template output.
    def bauplan_ui(node = nil, scope: nil, **props, &block)
      BauplanUI.fail_at("$", "pass a positional node or component keyword props, not both") unless node.nil? || props.empty?
      node = props if node.nil?
      @_bauplan_ui_sequence = @_bauplan_ui_sequence.to_i + 1
      @_bauplan_ui_fragment ||= SecureRandom.hex(6)
      scope ||= "view-#{@_bauplan_ui_fragment}-#{@_bauplan_ui_sequence}"
      return BodyView.render(node, scope: scope, rails_view: self, &block).html_safe if block
      View.new(BauplanUI.normalize(node), scope: scope, rails_view: self).call.html_safe
    end
  end

  # Phlex 2.4 escapes quotes and angle brackets in attributes, but passes
  # literal character references through. An untouched "&amp;" then submits
  # as "&". Adapt only this view, never Phlex globally or text children.
  class View < Phlex::HTML
    unless Phlex::SGML::Attributes.generate_attributes({title: "&amp;"}).include?("&amp;amp;")
      def self.escape_attribute(value)
        case value
        when String then value.include?("&") ? value.gsub("&", "&amp;") : value
        when Hash then value.transform_values { |v| escape_attribute(v) }
        when Array then value.map { |v| escape_attribute(v) }
        else value
        end
      end

      [Phlex::HTML::StandardElements, Phlex::HTML::VoidElements].each do |elements|
        elements.instance_methods(false).each do |element|
          define_method(element) do |**attrs, &block|
            attrs.transform_values! { |v| View.escape_attribute(v) }
            super(**attrs, &block)
          end
        end
      end

      def tag(name, **attrs, &block)
        attrs.transform_values! { |v| View.escape_attribute(v) }
        super(name, **attrs, &block)
      end
    end

    # The host view is available only to trusted Ruby renderers, not to the
    # authored tree. Standalone renderers can use a fallback when this is nil.
    attr_reader :rails_view

    def initialize(node, scope: "root", rails_view: nil)
      @rails_view = rails_view
      if rails_view && !scope.is_a?(String)
        prefix, record = scope.is_a?(Array) ? scope : [nil, scope]
        if record.respond_to?(:to_model) && (!scope.is_a?(Array) || (scope.length == 2 && /\A[\w-]+\z/.match?(prefix.to_s)))
          scope = ActionView::RecordIdentifier.dom_id(record, prefix)
          # Rails accepts punctuation in string primary keys. Keep ordinary
          # dom_ids readable and reserve one prefix for lossless encoding.
          scope = "encoded-#{scope.unpack1('H*')}" if scope.start_with?("encoded-") || !scope.match?(/\A[\w-]+\z/)
        end
      end
      BauplanUI.fail_at("scope", "expected letters, digits, underscore or dash") unless scope.is_a?(String) && scope.match?(/\A[\w-]+\z/)
      @node, @scope, @sequence = node, scope, 0
      @reserved_ids, @part_ids = {}, {}
      reserve_ids(node)
    end

    # Authored IDs have priority, even for later siblings or nested recipe output.
    def reserve_ids(value, owner = nil)
      case value
      when Hash
        @reserved_ids[value[:id]] = value[:ui] || true if value[:id]
        # An external submitter can precede or follow its form in the same tree.
        owner = value[:id] || value.object_id if value[:ui] == "form"
        if value[:ui] == "button" && value[:formaction]
          (@alternate_forms ||= {})[value[:form] || owner] = true
        elsif value[:ui] == "input" && value[:type] == "file" && value[:form]
          (@upload_forms ||= {})[value[:form]] = true
        end
        value.each_value { |item| reserve_ids(item, owner) }
      when Array
        value.each { |item| reserve_ids(item, owner) }
      end
    end

    def next_id
      loop do
        @sequence += 1
        id = "bpu-#{@scope}-#{@sequence}"
        return id unless @reserved_ids[id]
      end
    end

    # Reuse the same allocation at the target and at every referencing attribute.
    def part_id(owner, suffix)
      preferred = "#{owner}-#{suffix}"
      @part_ids[[owner, suffix]] ||= if @reserved_ids[preferred]
        next_id
      else
        @reserved_ids[preferred] = true
        preferred
      end
    end
    def view_template = draw(@node)
    def draw(node)
      send("draw_#{node.fetch(:ui)}", node)
    rescue Invalid => e
      raise if e.path.start_with?("$") || e.path == "scope"
      origin = node.instance_variable_get(:@bauplan_ui_path) || "$"
      path = origin + e.path.delete_prefix(node[:ui].to_s)
      raise Invalid.new(path, "#{e.path}: #{e.detail}")
    end
    def nodes(list) = list.each { |child| draw(child) }
    def attrs(n)
      a = n.slice(:id, :name, :disabled)
      n[:data]&.each { |k, v| a["data-#{k}"] = v }
      # Match the renderer's keyword spelling so generated relationships
      # replace, rather than duplicate, an authored ARIA attribute.
      n[:aria]&.each { |k, v| a[:"aria_#{k.tr('-', '_')}"] = v }
      a
    end
    def glyph(name)
      svg(class: "bpu-icon", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
          stroke_width: 1.9, stroke_linecap: "round", stroke_linejoin: "round", aria_hidden: "true") do |s|
        BauplanUI.icons.fetch(name.to_s).each { |tag, props| s.tag(tag.to_sym, **props) }
      end
    end
  end
end

require_relative "bauplan_ui/icons"
require_relative "bauplan_ui/project_leaf"
require_relative "bauplan_ui/messages"
require_relative "bauplan_ui/form_context"
require_relative "bauplan_ui/theme"
require_relative "bauplan_ui/component_tokens"
require_relative "bauplan_ui/previews"
require_relative "bauplan_ui/propshaft"
require_relative "bauplan_ui/actions"
require_relative "bauplan_ui/inline"
require_relative "bauplan_ui/phlex_integration"
require_relative "bauplan_ui/rails_body"
require_relative "bauplan_ui/primitives"
require_relative "bauplan_ui/components"
require_relative "bauplan_ui/media"
Dir[File.join(__dir__, "bauplan_ui/modules/*.rb")].sort.each { |file| require file }
require_relative "bauplan_ui/schema"
require_relative "bauplan_ui/constraints"
require_relative "bauplan_ui/diagnostics"
require_relative "bauplan_ui/semantics"
