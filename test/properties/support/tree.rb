# frozen_string_literal: true
require "json"
require "bauplan_ui"

module BauplanUIProperties
  # Reads BauplanUI.registry the way BauplanUI.check does. Trees here are JSON: string keys only.
  module Schema
    REGISTRY = BauplanUI.registry
    Site = Struct.new(:kind, :path, :type, :container, :key, :spec, :allowed)
    module_function

    def copy(value) = JSON.parse(JSON.generate(value))
    def props(spec) = spec[:required].merge(spec[:optional])

    # Component names for a slot, simplest first so a shrunk tree ends on a leaf such as text.
    def names(allowed)
      (@names ||= {})[allowed] ||= REGISTRY.select { |_, spec| allowed.nil? || allowed.include?(spec[:kind]) }.keys
        .sort_by { |name| [leaf?(name) ? 0 : 1, REGISTRY[name][:required].length, name] }
    end

    # Components whose catalog example holds (or is) the named one.
    def holding(name)
      (@holding ||= {})[name] ||= REGISTRY.keys.select do |key|
        key == name || sites(BauplanUI.catalog.dig(key, "example")).any? { |site| site.kind == :node && site.spec.equal?(REGISTRY[name]) }
      end
    end

    # How deeply the named component nests inside itself; 0 when the tree has none.
    def nesting(value, name)
      inner = (value.is_a?(Hash) ? value.values : value.is_a?(Array) ? value : []).map { |item| nesting(item, name) }.max.to_i
      inner + (value.is_a?(Hash) && value["ui"] == name ? 1 : 0)
    end

    def leaf?(name) = REGISTRY.fetch(name)[:required].each_value.none? { |type| needs_nodes?(type) }

    def needs_nodes?(type)
      return false unless type.is_a?(Hash)
      return true if type[:node]
      return type.fetch(:min, 0).positive? if type[:slot]
      return type.fetch(:min, 1).positive? && needs_nodes?(type[:list]) if type[:list]
      return needs_nodes?(type[:row]) if type[:row]
      type[:record] ? type[:record].each_value.any? { |field| needs_nodes?(field) } : false
    end

    # Every typed location in an authored tree, with the path BauplanUI reports for it.
    def sites(node, path = "$", allowed = nil, container = nil, key = nil, out = [])
      return out unless node.is_a?(Hash) && (spec = REGISTRY[node["ui"].to_s])
      out << Site.new(:node, path, nil, container, key, spec, allowed)
      props(spec).each do |name, type|
        next unless node.key?(name.to_s)
        type = {slot: allowed} if spec[:kind] == :layout && allowed && type == :children
        walk(node, name.to_s, type, "#{path}.#{name}", out)
      end
      out
    end

    def walk(container, key, type, path, out)
      value = container[key]
      out << Site.new(:value, path, type, container, key)
      if type == :children
        value.each_index { |i| sites(value[i], "#{path}[#{i}]", nil, value, i, out) }
      elsif type == :inline && value.is_a?(Array)
        value.each_with_index do |run, i|
          next unless run.is_a?(Hash) && run.key?("href")
          record(run, {record: BauplanUI::INLINE_RUNS.fetch(:link)}, "#{path}[#{i}]", out)
        end
      elsif !type.is_a?(Hash)
        nil
      elsif type[:row]
        if value.is_a?(Array)
          value.each_index { |i| walk(value, i, type[:row], "#{path}[#{i}]", out) }
        else
          record(value, {record: {label: :text, cells: {list: type[:row]}}, optional: BauplanUI::INTERACTION}, path, out)
        end
      elsif type[:list]
        value.each_index { |i| walk(value, i, type[:list], "#{path}[#{i}]", out) }
      elsif type[:record]
        record(value, type, path, out)
      elsif type[:node]
        sites(value, path, type[:node], container, key, out)
      elsif type[:slot]
        value.each_index { |i| sites(value[i], "#{path}[#{i}]", type[:slot], value, i, out) }
      end
    end

    def record(value, type, path, out)
      out << Site.new(:record, path, type, value)
      type[:record].merge(type.fetch(:optional, {})).each do |name, field|
        walk(value, name.to_s, field, "#{path}.#{name}", out) if value.key?(name.to_s)
      end
    end

    # The same tree as Ruby authors write it: symbol keys, symbol enum values and symbol ui.
    def symbolic(tree)
      tree = copy(tree)
      sites(tree).each do |site|
        if site.kind == :node
          target = site.container ? site.container[site.key] : tree
          target["ui"] = target["ui"].to_sym
        elsif (site.type.is_a?(Array) || site.type == :icon) && site.container[site.key].is_a?(String)
          site.container[site.key] = site.container[site.key].to_sym
        end
      end
      symbolize(tree)
    end

    def symbolize(value)
      case value
      when Hash then value.to_h { |key, item| [key.to_sym, symbolize(item)] }
      when Array then value.map { |item| symbolize(item) }
      else value
      end
    end

    # Does an error path name a place in this tree? The last step may be the missing key itself.
    def resolves?(tree, path)
      steps = path.to_s.scan(/\.([^.\[\]>]+)|\[(\d+)\]|>(\w+)/)
      return false unless path.to_s.start_with?("$")
      here = tree
      steps.each_with_index do |(name, index, recipe), i|
        if recipe
          # Renderer diagnostics name the expanded tree. Check the named
          # recipe at this exact location before following its output.
          return false unless here.is_a?(Hash) && here["ui"] == recipe && BauplanUI.recipes.key?(recipe)
          here = copy(BauplanUI.normalize(here))
        elsif name
          return i == steps.length - 1 unless here.is_a?(Hash) && here.key?(name)
          here = here[name]
        else
          return false unless here.is_a?(Array) && index.to_i < here.length
          here = here[index.to_i]
        end
      end
      true
    end
  end

  # How much of the registry the generators actually reached, across every run of a process.
  module Coverage
    TALLY = Hash.new { |hash, name| hash[name] = Hash.new(0) }
    REASONS = Hash.new(0)
    module_function

    def count(name, outcome) = TALLY[name][outcome] += 1

    def report(io, verbose: false)
      return if TALLY.empty?
      all = Schema::REGISTRY.keys
      built = all.select { |name| TALLY[name][:schema].positive? }
      io.puts "generated #{TALLY.count { |_, t| t.values.sum.positive? }}/#{all.length} components; " \
              "#{built.length} built from the registry alone, #{all.count { |name| TALLY[name][:override].positive? }} from typed overrides"
      return unless verbose
      all.each { |name| io.puts format("  %-18s schema %-5d override %-5d example %-5d rejected %d", name, *TALLY[name].values_at(:schema, :override, :example, :rejected)) }
      io.puts "  never built from the registry alone: #{(all - built).join(", ")}"
      REASONS.sort_by { |_, n| -n }.first(25).each { |reason, n| io.puts format("  %5d  %s", n, reason) }
    end
  end

  # Builds valid trees from the registry. Each node is drawn one of three ways:
  #   0  from its typed schema alone (required props, a random subset of optional ones)
  #   1  from its catalog example with some props redrawn from the schema
  #   2  the catalog example as written
  # Types cannot express cross-field rules, so a drawn node is validated on its own and
  # replaced by its example when BauplanUI rejects it. The result is valid by construction.
  class TreeGen
    TEXT = ["Save", "A", "Très bien 界 🎹", "<i data-pwn>x</i>", "\" data-pwn=\"1", "Tom & Jerry's", "line\nbreak",
            "A label long enough to wrap on a narrow screen and push its neighbours around"].freeze
    HREFS = ["/tracks/1", "?page=2", "#top", "https://example.com/a?b=c&d=e", "mailto:a@example.com", "tel:+15550100"].freeze
    SPACING = ["", " ", "  ", "\n", " \t "].freeze
    SKIP = %i[attribute].freeze # Model bindings belong to the Rails differential suite.
    LOCAL = ["/tracks", "/tracks/1", "/tracks?page=2", "/search#results"].freeze
    VERBS = %w[get post put patch delete].freeze
    # Appended, not inserted, so earlier choices keep their index. Older checkouts lack the newer two.
    SOURCES = %w[checkbox switch input select native_select]
      .concat(%w[radio_group].select { |ui| defined?(BauplanUI::CONDITIONAL_VALUES) && BauplanUI::CONDITIONAL_VALUES.include?(ui) }).freeze
    BLANK_OPTIONS = defined?(BauplanUI::FORM_SELECT_OPTION) && BauplanUI::FORM_SELECT_OPTION.dig(:record, :value) == :string
    # Built by hand: their rules (no form in a form, a source that exists) are not in the types.
    COMPOSED = %w[form conditional].freeze
    NESTING = {"form" => 1, "conditional" => 2}.freeze
    attr_reader :crashes, :rejections

    # ids: true gives every node an id, which is what makes BauplanUI derive further ids from it.
    def initialize(draw, budget: 12, depth: 3, ids: false)
      @draw, @budget, @depth, @force_ids = draw, budget, depth, ids
      @ids, @serial, @crashes, @rejections = {}, 0, [], []
      @within = Hash.new(0)
    end

    def node(allowed = nil, depth = 0)
      @budget -= 1
      tight = @budget <= 0 || depth >= @depth
      pool = Schema.names(allowed).select { |name| fits?(name, allowed) }
      pool = pool.select { |name| Schema.leaf?(name) }.then { |leaves| leaves.empty? ? pool : leaves } if tight
      name = @draw.pick(pool)
      return composed(name, allowed, depth) if COMPOSED.include?(name)
      mode = tight && !Schema.leaf?(name) ? 2 : @draw.int(0, 2)
      candidate = mode.zero? ? from_schema(name, allowed, depth) : (mode == 1 ? overridden(name, allowed, depth) : nil)
      (candidate && accept(candidate, allowed, mode)) || fallback(name, allowed)
    end

    # A tree rooted at a composed node: the whole registry rarely draws one.
    def rooted(name)
      @budget -= 1
      composed(name, nil, 0)
    end

    private

    def fits?(name, allowed)
      return false if @within["form"].positive? && Schema.holding("form").include?(name)
      return true unless name == "conditional"
      # It comes as a stack holding the source control and the conditional, so all three must fit.
      @within[name] < NESTING.fetch(name) &&
        (!allowed || [:layout, :control, Schema::REGISTRY.fetch(name)[:kind]].all? { |kind| allowed.include?(kind) })
    end

    # Never replaced by a catalog example: valid_trees must see the implementation reject these.
    def composed(name, allowed, depth)
      Coverage.count(name, :override)
      @within[name] += 1
      name == "form" ? form(allowed, depth) : conditional(allowed, depth)
    ensure
      @within[name] -= 1
    end

    def form(allowed, depth)
      spec = Schema::REGISTRY.fetch("form")
      node = {"ui" => "form"}
      Schema.props(spec).each do |key, type|
        required = spec[:required].key?(key)
        case key
        when :url then node["url"] = @draw.pick(LOCAL)
        when :method then node["method"] = @draw.pick(type.is_a?(Array) ? type : VERBS)
        when :children then node["children"] = value(type, key, allowed, depth)
        when :data then node["data"] = {"preserve-draft" => "true"} if @draw.rarely
        when :id then node["id"] = uid if required || @force_ids || @draw.rarely
        else node[key.to_s] = value(type, key, allowed, depth) if required || (!SKIP.include?(key) && @draw.rarely)
        end
      end
      submit(node["children"]) if @draw.bool
      node
    end

    # A named native control and the button that sends it.
    def submit(children)
      button = {"ui" => "button", "label" => text, "type" => "submit"}
      button["formnovalidate"] = @draw.bool if Schema.props(Schema::REGISTRY.fetch("button")).key?(:formnovalidate)
      children.push({"ui" => "input", "label" => text, "name" => "q-#{@serial += 1}"}, button)
    end

    def conditional(allowed, depth)
      source = source_control
      node = {"ui" => "conditional", "source" => source["id"]}
      case source["ui"]
      when "checkbox", "switch" then node["checked"] = @draw.bool
      when "input" then node["equals"] = @draw.pick(TEXT - ["line\nbreak"])
      else node["equals"] = @draw.pick(source["options"].is_a?(Hash) ? source["options"].keys : source["options"].map { |o| o["value"] })
      end
      node["legend"] = text if @draw.bool
      type = Schema.props(Schema::REGISTRY.fetch("conditional")).fetch(:children)
      node["children"] = value(type, :children, allowed, depth + 1)
      node["children"] << {"ui" => "text", "text" => text} if node["children"].empty? && (!allowed || allowed.include?(:content))
      @budget -= 1
      {"ui" => "stack", "children" => @draw.rarely ? [node, source] : [source, node]}
    end

    def source_control
      ui = @draw.pick(SOURCES)
      node = {"ui" => ui, "label" => text, "id" => uid, "name" => "when-#{@serial += 1}"}
      case ui
      when "select" then node["options"] = {"draft" => text, "final" => text}
      when "native_select", "radio_group" then node["options"] = [{"value" => "draft", "label" => text}, {"value" => "final", "label" => text}]
      end
      node["options"].unshift("value" => "", "label" => "Any") if ui == "native_select" && BLANK_OPTIONS && @draw.bool
      node
    end

    # Only a layout depends on where it sits: its children must fit the slot it was put in.
    def fallback(name, allowed)
      Coverage.count(name, :example)
      node = example(name)
      return node unless allowed && Schema::REGISTRY.fetch(name)[:kind] == :layout
      BauplanUI.validate(Schema.copy(node), "$", allowed: allowed)
      node
    rescue BauplanUI::Invalid
      {"ui" => name, "children" => []}
    end

    def accept(candidate, allowed, mode)
      BauplanUI.validate(Schema.copy(candidate), "$", allowed: allowed)
      Coverage.count(candidate["ui"], mode.zero? ? :schema : :override)
      candidate
    rescue BauplanUI::Invalid => e
      Coverage.count(candidate["ui"], :rejected)
      Coverage::REASONS["#{candidate["ui"]}: #{e.detail.to_s.gsub(/"[^"]*"|\d+/, "_")[0, 90]}"] += 1
      @rejections << {"node" => candidate, "allowed" => allowed&.map(&:to_s)} if @rejections.length < 3
      nil
    rescue StandardError => e
      @crashes << {"node" => candidate, "allowed" => allowed&.map(&:to_s), "error" => "#{e.class}: #{e.message}"}
      nil
    end

    def from_schema(name, allowed, depth)
      spec = Schema::REGISTRY.fetch(name)
      node = {"ui" => name}
      fill(node, spec[:required], spec[:optional], allowed, depth)
      settle(node, spec, allowed, depth)
      node
    end

    def overridden(name, allowed, depth)
      spec = Schema::REGISTRY.fetch(name)
      node = example(name)
      keys = Schema.props(spec).keys - BauplanUI::INTERACTION.keys - SKIP - %i[id]
      Array.new(@draw.int(1, 3)) { @draw.pick(keys) }.uniq.each do |key|
        node[key.to_s] = value(Schema.props(spec)[key], key, allowed, depth)
      end
      settle(node, spec, allowed, depth)
      node
    end

    # A catalog example whose ids, and the references to them, are unique to this instance.
    def example(name)
      node = Schema.copy(BauplanUI.catalog.fetch(name).fetch("example"))
      ids = Schema.sites(node).select { |site| site.type == :id && site.container[site.key].is_a?(String) }
      renamed = ids.select { |site| site.key == "id" }.to_h { |site| [site.container["id"], "#{site.container["id"]}-x#{@serial += 1}"] }
      ids.each { |site| site.container[site.key] = renamed.fetch(site.container[site.key], site.container[site.key]) }
      renamed.each_value { |id| @ids[id] = true }
      node
    end

    def fill(out, required, optional, allowed, depth)
      required.each { |key, type| out[key.to_s] = value(type, key, allowed, depth) }
      interactive = required.merge(optional)[:action] == :action
      optional.each do |key, type|
        next if SKIP.include?(key) || (interactive && key != :disabled && BauplanUI::INTERACTION.key?(key))
        out[key.to_s] = value(type, key, allowed, depth) if (key == :id && @force_ids) || @draw.rarely(@force_ids ? 2 : 4)
      end
      # A menu item that opens a dialog takes no other binding, and a checkbox item never navigates.
      # Dropping keys costs no draw; conflicting mixtures are the menu_item_bindings property's job.
      interact(out, required.merge(optional)) if interactive && !out.key?("href") && !out.key?("action") && !out.key?("dialog")
      out.delete("checked") if interactive && out.key?("href")
      out.delete("dialog") if out.key?("dialog") && (out.key?("checked") || out.key?("href") || out.key?("action"))
    end

    # One coherent binding: navigation, a Stimulus action or a mutation. Never a random mixture.
    def interact(out, fields)
      set = ->(key, value) { out[key.to_s] = value if fields.key?(key) }
      case @draw.int(0, 3)
      when 1
        set.call(:href, @draw.pick(HREFS))
        set.call(:target, "_blank") if @draw.rarely
      when 2
        set.call(:action, @draw.pick(%w[player#play queue-item#moveUp]))
        set.call(:params, {"track-id" => "42"}) if @draw.bool
      when 3
        set.call(:href, "/tracks/1")
        set.call(:method, @draw.pick(%w[post put patch delete]))
        set.call(:confirm, text) if @draw.bool
      end
      # A bound target is neither a form control nor a closer (BauplanUI.validate_interaction).
      return unless out.key?("href") || out.key?("action")
      (%w[type close formnovalidate] + (out.key?("href") ? %w[pressed form value name] : [])).each { |key| out.delete(key) }
    end

    # Satisfy the declarative rules in the registry; renderer-only rules are left to validation.
    def settle(node, spec, allowed, depth)
      props = Schema.props(spec)
      if node.key?("formnovalidate") # Only a submit button may carry it.
        node["href"] || node["action"] ? node.delete("formnovalidate") : node["type"] = "submit"
      end
      spec[:rules].each do |rule|
        # Overlays need a trigger or an explicit open state; draw one rather than losing the node.
        if (keys = rule[:any]) && keys.none? { |key| node.key?(key.to_s) }
          key = @draw.pick(keys)
          node[key.to_s] = key == :trigger ? {"ui" => "button", "label" => text} : value(props[key], key, allowed, depth)
        end
        if rule[:when]&.all? { |key, expected| node[key.to_s] == expected }
          Array(rule[:require]).each { |key| node[key.to_s] = value(props[key], key, allowed, depth) unless node.key?(key.to_s) }
          Array(rule[:exclude]).each { |key| node.delete(key.to_s) }
        end
        node[rule[:opener].to_s] = {"ui" => "button", "label" => text} if rule[:opener] && node.key?(rule[:opener].to_s)
        if (key = rule[:choice]) && node.key?(key.to_s)
          node[key.to_s] = @draw.pick(node["options"].keys)
        end
        next unless (key = rule[:columns]) && node[key.to_s].is_a?(Array)
        width = node["headers"].length
        cell = props[key][:list].then { |row| row[:row] || row[:list] }
        node[key.to_s].each do |row|
          row.pop while row.length > width
          row << value(cell, key, allowed, depth) while row.length < width
        end
      end
    end

    def value(type, key, allowed, depth)
      case type
      when Array then @draw.pick(type)
      when Hash then structured(type, key, allowed, depth)
      when :children then slot(allowed, 0, depth)
      when :text then text
      when :inline then inline
      when :inline_label then inline(links: false)
      when :string then @draw.pick([""] + TEXT)
      when :bool then @draw.bool
      when :id then key == :id ? uid : @draw.pick(%w[main-form results_frame])
      when :integer then @draw.int(0, 12)
      when :number then @draw.pick([0, 1, -3, 2.5, 1_000_000])
      when :date then @draw.pick(%w[2026-01-01 2024-02-29 2026-12-31 1999-07-04])
      when :action then @draw.pick(%w[player#play queue-item#moveUp])
      when :href then @draw.pick(HREFS)
      when :src then @draw.pick(%w[/art/cover.jpg https://example.com/a.png])
      when :icon then @draw.pick(BauplanUI::ICONS.keys.sort)
      when :labels then Array.new(@draw.int(1, 3)) { text }
      when :attrs then key == :aria ? @draw.pick([{}, {"description" => text}]) : @draw.pick([{}, {"qa" => "row"}, {"track-id" => "42", "qa" => text}])
      when :choices then Array.new(@draw.int(1, 3)) { |i| ["option-#{i}", text] }.to_h
      else raise ArgumentError, "the generator does not know type #{type.inspect}"
      end
    end

    def structured(type, key, allowed, depth)
      if (bounded = %i[integer number].find { |name| type.key?(name) })
        low, high = type.fetch(bounded)
        @draw.pick([low, high, low + (high - low) / 2].uniq)
      elsif type[:row] then Array.new(@draw.int(1, 3)) { value(type[:row], key, allowed, depth) }
      elsif type[:list] then Array.new(@draw.int(type.fetch(:min, 1), 3)) { value(type[:list], key, allowed, depth) }
      elsif type[:record] then {}.tap { |record| fill(record, type[:record], type.fetch(:optional, {}), allowed, depth) }
      elsif type[:node] then node(type[:node], depth + 1)
      elsif type[:slot] then slot(type[:slot], type.fetch(:min, 0), depth)
      else raise ArgumentError, "the generator does not know type #{type.inspect}"
      end
    end

    def slot(kinds, min, depth)
      room = @budget.positive? && depth < @depth
      Array.new(room ? @draw.int(min, [min, 3].max) : min) { node(kinds, depth + 1) }
    end

    def text = @draw.pick(TEXT)

    # Link labels use the same grammar minus links. Emphasis always holds plain text.
    def inline(links: true)
      return text if @draw.bool
      runs = Array.new(@draw.int(1, 4)) do
        case @draw.int(0, links ? 3 : 2)
        when 0 then @draw.pick(SPACING + TEXT)
        when 1 then {"strong" => text}
        when 2 then {"em" => text}
        else {"label" => inline(links: false), "href" => @draw.pick(HREFS)}
        end
      end
      # Spacing may stand between runs, but something has to be readable.
      runs.all? { |run| run.is_a?(String) && run.strip.empty? } ? runs << text : runs
    end

    # Author ids are unique, yet close to the ids BauplanUI derives (title and title-hint).
    def uid
      base = @draw.pick(%w[n title owner]) + @draw.pick(["", "-hint", "-error", "-help", "-label", "-input", "-1"])
      # n-1 can be a direct draw before two draws of n; skip occupied suffixes.
      id = base
      id = "#{base}-#{@serial += 1}" while @ids[id]
      @ids[id] = true
      id
    end
  end

  # Breaks exactly one thing in a valid tree and says where BauplanUI must report it.
  module Corrupt
    module_function

    def call(tree, draw)
      list = Schema.sites(tree)
      site = draw.pick(list)
      case site.kind
      when :node then node(tree, site, draw)
      when :record then record(site, draw)
      else
        wrong, suffix = draw.pick(wrong_values(site.type))
        site.container[site.key] = wrong
        ["#{wrong.inspect} for #{label(site.type)}", site.path + suffix]
      end
    end

    def node(tree, site, draw)
      target = site.container ? site.container[site.key] : tree
      required = site.spec[:required].keys.map(&:to_s) & target.keys
      moves = %i[unknown_prop bad_ui]
      moves << :drop_required unless required.empty?
      # A page's main slot accepts every built-in kind.
      if site.allowed && site.container
        # A swapped-in form could land inside a form, and a conditional without its source:
        # either would be a second broken thing.
        outsiders = Schema::REGISTRY.reject { |_, spec| site.allowed.include?(spec[:kind]) }.keys.sort -
                    Schema.holding("form") - Schema.holding("conditional")
        moves << :wrong_kind unless outsiders.empty?
      end
      case draw.pick(moves)
      when :unknown_prop
        target["zz_bogus"] = true
        ["unknown prop on #{target["ui"]}", "#{site.path}.zz_bogus"]
      when :bad_ui
        was = target["ui"]
        target["ui"] = "zz_no_such_node"
        ["unknown ui replacing #{was}", "#{site.path}.ui"]
      when :drop_required
        key = draw.pick(required)
        target.delete(key)
        ["#{target["ui"]} without required #{key}", "#{site.path}.#{key}"]
      else
        name = draw.pick(outsiders)
        site.container[site.key] = Schema.copy(BauplanUI.catalog.fetch(name).fetch("example"))
        ["#{name} where only #{site.allowed.join("/")} fits", site.path]
      end
    end

    def record(site, draw)
      required = site.type[:record].keys.map(&:to_s) & site.container.keys
      if required.empty? || draw.bool
        site.container["zz_bogus"] = true
        ["unknown record field", "#{site.path}.zz_bogus"]
      else
        key = draw.pick(required)
        site.container.delete(key)
        ["record without required #{key}", "#{site.path}.#{key}"]
      end
    end

    def label(type) = type.is_a?(Hash) ? type.keys.first.to_s : (type.is_a?(Array) ? "enum" : type.to_s)

    # [wrong value, path suffix] pairs. Every value is JSON, so a fixture carries it unchanged.
    def wrong_values(type)
      here = ->(*values) { values.map { |value| [value, ""] } }
      case type
      when Array then here.call("zz-nope", 99.5)
      when Hash
        if type[:integer] then here.call(type[:integer][1] + 1, type[:integer][0] - 1, "3", 1.5)
        elsif type[:number] then here.call(type[:number][1] + 1, "3")
        elsif type[:list] then here.call("zz", 5, *(type.fetch(:min, 1).positive? ? [[]] : []))
        else here.call(5, "zz")
        end
      when :children then here.call(5, {"ui" => "text", "text" => "not a list"})
      when :integer then here.call("1", 1.5, true)
      when :number then here.call("1", nil)
      when :date then here.call("2026-02-30", "26-01-01", 20_260_101, "2026-01-01T00:00")
      when :action then here.call("nohash", "player#play now", "#play", 5)
      when :href then here.call("javascript:alert(1)", "//evil.example", "http://insecure.example", "/a b", "relative/path", 5)
      when :src then here.call("//evil.example/x.png", "javascript:alert(1)", "relative.png", "data:image/png;base64,AA==")
      when :labels then here.call([], 5, "zz") + [[["ok", " "], "[1]"]]
      when :text then here.call("", "   ", 5, nil)
      when :inline_label
        here.call("", "  ", 5, nil, [], ["", " \t"], {"em" => "bare record"}) + [
          [["ok", ["nested"]], "[1]"], [[{"strong" => ["nested"]}], "[0].strong"],
          [[{"em" => " "}], "[0].em"], [["ok", {"label" => "nested", "href" => "/a"}], "[1].label"]
        ]
      when :inline
        # No "": a hidden text node may hold one, so it is not always an error.
        link = ->(href) { {"label" => "x", "href" => href} }
        here.call("   ", 5, nil, [], ["  ", ""], {"strong" => "bare record"}) + [
          [[1], "[0]"], [["ok", ["nested"]], "[1]"], [["ok", nil], "[1]"],
          [[{"html" => "<b>x</b>"}], "[0].html"], [[{"strong" => "x", "class" => "y"}], "[0].class"],
          [[{"strong" => "  "}], "[0].strong"], [["ok", {"em" => 5}], "[1].em"],
          [[{"label" => "x"}], "[0].href"], [[{"href" => "/a"}], "[0].label"],
          [[link.call("javascript:alert(1)")], "[0].href"], [["ok", link.call("//evil.example")], "[1].href"]
        ]
      when :id then here.call("has space", "", 5)
      when :string then here.call(5, true, nil)
      when :bool then here.call("true", 1, nil)
      when :icon then here.call("zz-nope")
      when :attrs then here.call({"Bad Key" => "x"}, 5) + [[{"ok" => 5}, ".ok"]]
      when :choices then here.call({}, 5, "zz") + [[{"a" => " "}, ".a"]]
      else raise ArgumentError, "no corruption for type #{type.inspect}"
      end
    end
  end
end
