# frozen_string_literal: true

module BauplanUIProperties
  # Non-hint :inline fields: how to place a value, and the element that receives it.
  INLINE_TARGETS = {
    "text.text" => [->(v) { {"ui" => "text", "text" => v} }, ".bpu-text"],
    "empty.description" => [->(v) { {"ui" => "empty", "title" => "No plans", "description" => v} }, ".bpu-empty-desc"],
    "item.description" => [->(v) { {"ui" => "item", "title" => "Plan", "description" => v} }, ".bpu-item-desc"],
    "alert.description" => [->(v) { {"ui" => "alert", "title" => "Notice", "description" => v} }, ".bpu-alert-desc"],
    "card.description" => [->(v) { {"ui" => "card", "title" => "Review", "description" => v, "children" => []} }, ".bpu-panel-head p"],
    "description_list.value" => [->(v) { {"ui" => "description_list", "items" => [{"term" => "Room", "value" => v}]} }, ".bpu-dl-value"],
    "description_list.detail" => [->(v) { {"ui" => "description_list", "items" => [{"term" => "Room", "value" => "B2", "detail" => v}]} }, ".bpu-dl-detail"],
    "message.text" => [->(v) { {"ui" => "message", "author" => "Maya", "text" => v} }, ".bpu-bubble-text"],
    "bubble.text" => [->(v) { {"ui" => "bubble", "text" => v} }, ".bpu-bubble-text"]
  }.freeze
  # Components that can be bound as a whole, where a link must not end up inside the control.
  INLINE_SURFACES = %w[item.description card.description].freeze

  def self.run_text(run)
    return run if run.is_a?(String)
    run["strong"] || run["em"] || Array(run.fetch("label")).map { |part| run_text(part) }.join
  end

  def self.check_runs(element, value, links: true)
    runs = Array(value)
    # Disabled items unwrap only the anchor, not the emphasis inside it.
    unless links
      runs = runs.flat_map { |run| run.is_a?(Hash) && run.key?("href") ? Array(run.fetch("label")) : [run] }
    end
    expected = runs.map { |run| run_text(run) }.join
    ensure!(element.text == expected) { "text is #{element.text.inspect}, not #{expected.inspect}" }
    records = runs.grep(Hash)
    tags = records.map { |run| run.key?("href") ? "a" : run.keys.first }
    children = element.element_children
    ensure!(children.map(&:name) == tags) { "elements are #{children.map(&:name)}, not #{tags}" }
    children.each_with_index do |child, i|
      run = records[i]
      allowed = child.name == "a" ? %w[class href] : []
      ensure!((child.attribute_nodes.map(&:name) - allowed).empty?) { "#{child.name} carries #{child.attribute_nodes.map(&:name)}" }
      if child.name == "a"
        ensure!(child["href"] == run.fetch("href"), "link destination changed")
        check_runs(child, run.fetch("label"))
      else
        ensure!(child.element_children.empty? && child.text == run.fetch(child.name), "#{child.name} changed its content")
      end
    end
  end

  property :inline_runs, "inline runs keep their order, spacing and escaping in every field, and a link never nests in a control",
    generate: lambda { |draw|
      target = draw.pick(INLINE_TARGETS.keys)
      {"target" => target, "value" => TreeGen.new(draw).send(:inline),
       "bound" => INLINE_SURFACES.include?(target) && draw.bool}
    },
    check: lambda { |input|
      require "nokogiri"
      name, value = input.fetch("target"), input.fetch("value")
      build, selector = INLINE_TARGETS.fetch(name)
      node = build.call(value)
      node.merge!("href" => "/plans/1", "label" => "Open plan") if input["bound"] && name == "card.description"
      node["href"] = "/plans/1" if input["bound"] && name == "item.description"
      before = Schema.copy(node)

      html = BauplanUI.render(node)
      ensure!(node == before, "rendering changed the authored tree")
      ensure!(BauplanUI.render(Schema.symbolize(Schema.copy(node))) == html, "symbol keys render differently")
      ensure!(BauplanUI.render(JSON.parse(JSON.generate(BauplanUI.validate(node)))) == html, "a normalized tree renders differently")
      ensure!(BauplanUI.diagnose(node).empty?, "diagnose rejects what render accepts")
      ensure!(control_depth(html) <= 1, "a link is nested inside another control")

      found = Nokogiri::HTML5.fragment(html).css(selector)
      ensure!(found.size == 1) { "expected one #{selector}, got #{found.size}" }
      check_runs(found.first, value)
      linked = !found.first.css("a").empty?
      ensure!(BauplanUI.inline_link?(value) == linked, "inline_link? disagrees with the markup")
      ensure!(BauplanUI.inline_link?(Schema.symbolize(Schema.copy(value))) == linked, "inline_link? misses symbol keys")
      if name == "item.description"
        disabled = BauplanUI.render(node.merge("href" => "/plans/1", "disabled" => true))
        fragment = Nokogiri::HTML5.fragment(disabled)
        ensure!(fragment.css("a").empty?, "disabled item retained an anchor")
        check_runs(fragment.at_css(selector), value, links: false)
      end
    }

  HINT_TARGETS = Schema::REGISTRY.filter_map { |name, spec| name if spec[:optional].key?(:hint) }.freeze

  property :inline_hints, "formatted hints preserve descriptions and error precedence without nesting links in labels",
    generate: lambda { |draw|
      name = draw.pick(HINT_TARGETS)
      label = [draw.pick(TreeGen::TEXT), draw.pick(TreeGen::SPACING), {draw.pick(%w[strong em]) => draw.pick(TreeGen::TEXT)}]
      {"target" => name, "hint" => ["Review ", {"label" => label, "href" => draw.pick(TreeGen::HREFS)}]}
    },
    check: lambda { |input|
      require "nokogiri"
      name, hint = input.values_at("target", "hint")
      node = Schema.copy(BauplanUI.catalog.fetch(name).fetch("example")).except("error").merge("id" => "plan", "hint" => hint)
      shared = %w[field select date_picker].include?(name)
      help_id = shared ? "plan-help" : "plan-hint"
      selector = name == "progress" ? ".bpu-progress-hint" : "##{help_id}"
      errors = Schema::REGISTRY.fetch(name)[:optional].key?(:error) ? [nil, "Missing <value>"] : [nil]
      errors.each do |error|
        node["error"] = error if error
        html = BauplanUI.render(node)
        ensure!(control_depth(html) <= 1, "#{name} nests a hint link in a label or control")
        check_ids(html, node)
        fragment = Nokogiri::HTML5.fragment(html)
        help = fragment.at_css(selector)
        ensure!(help, "#{name} lost its help element")
        check_runs(help, shared && error ? error : hint)
        next if name == "progress"
        ids = fragment.css("[aria-describedby]").flat_map { |control| control["aria-describedby"].split }
        ensure!(ids.include?(help_id), "#{name} lost its help reference")
        if error && !shared
          ensure!(ids.include?("plan-error") && fragment.at_css("#plan-error").text == error, "#{name} lost its error")
        end
      end
    }

  property :inline_label_paths, "invalid link labels fail at the offending run in trees and template parts",
    generate: lambda { |draw|
      label, suffix = draw.pick(Corrupt.wrong_values(:inline_label))
      {"label" => label, "suffix" => suffix}
    },
    check: lambda { |input|
      part = {"label" => input.fetch("label"), "href" => "/plans"}
      suffix = ".label#{input.fetch("suffix")}"
      tree = {"ui" => "text", "text" => ["See ", part]}
      PROPERTIES.fetch("corruption_paths").check.call("tree" => tree, "mutation" => "invalid inline label", "path" => "$.text[1]#{suffix}")
      error = failure_of(part) { |copy| BauplanUI.inline("See %{plan}", plan: copy) }
      ensure!(error&.path == "$.plan#{suffix}") { "invalid label reported at #{error&.path.inspect}" }
    }

  property :inline_template, "BauplanUI.inline puts each named part where the translated template names it",
    generate: lambda { |draw|
      names = %w[sheet author count].first(draw.int(1, 3))
      parts = names.to_h do |name|
        word = draw.pick(["A-101", "Ada", "%{sheet}", "100%", "<b>", " "])
        visible = word == " " ? "B2" : word
        label = draw.bool ? visible : [word, " ", {"strong" => visible}, {"em" => visible}]
        [name, draw.pick([word, {"strong" => visible}, {"em" => visible}, {"label" => label, "href" => "/sheets/1"}])]
      end
      # Every name once or more, in any order: languages move placeholders around.
      order = names.dup
      order = Array.new(order.length) { order.delete_at(draw.int(0, order.length - 1)) }
      order += Array.new(draw.int(0, 2)) { draw.pick(names) }
      literals = Array.new(order.length + 1) { draw.pick(["", " ", "Review ", ": ", "%%", "50% ", "%{", "界"]) }
      # A "%{" left open would swallow the next placeholder.
      literals = literals.map { |literal| literal == "%{" ? "{ " : literal }
      {"parts" => parts, "order" => order, "literals" => literals}
    },
    check: lambda { |input|
      parts, order, literals = input.values_at("parts", "order", "literals")
      template = literals.zip(order).map { |literal, name| "#{literal}#{"%{#{name}}" if name}" }.join
      arguments = -> { parts.to_h { |name, part| [name.to_sym, Schema.copy([part]).first] } }
      expected = literals.zip(order).map do |literal, name|
        "#{literal.gsub("%%", "%")}#{BauplanUIProperties.run_text(parts.fetch(name)) if name}"
      end.join

      if expected.strip.empty? && order.all? { |name| parts[name].is_a?(String) }
        error = failure_of(template) { |copy| BauplanUI.inline(copy, **arguments.call) }
        ensure!(error&.path == "$.template", "an all-blank sentence was accepted")
        next
      end
      runs = BauplanUI.inline(template, **arguments.call)
      flat = JSON.parse(JSON.generate(runs.map { |run| run.is_a?(Hash) ? run.transform_keys(&:to_s) : run }))
      ensure!(flat.map { |run| BauplanUIProperties.run_text(run) }.join == expected) { "#{flat.inspect} does not read #{expected.inspect}" }
      records = order.map { |name| parts[name] }.grep(Hash)
      ensure!(flat.grep(Hash) == records, "records left their placeholder order")
      ensure!(BauplanUI.validate(ui: :text, text: runs), "the runs are not a valid inline value")

      name = order.first
      array = failure_of(template) { |copy| BauplanUI.inline(copy, **arguments.call.merge(name.to_sym => [parts.fetch(name)])) }
      ensure!(array&.path == "$.#{name}", "a direct array substitution was accepted")
      missing = failure_of(template) { |copy| BauplanUI.inline(copy, **arguments.call.except(name.to_sym)) }
      ensure!(missing&.path == "$.template", "a missing part was not reported on the template")
      extra = failure_of(template) { |copy| BauplanUI.inline(copy, **arguments.call, unused: "x") }
      ensure!(extra&.path == "$.unused", "an unused part was accepted")
    }
end
