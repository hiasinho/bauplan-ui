# frozen_string_literal: true

module BauplanUIProperties
  # Every :inline field: how to place a value, and the element that receives it.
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

  def self.run_text(run) = run.is_a?(String) ? run : run.values_at("strong", "em", "label").compact.first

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

      runs = value.is_a?(Array) ? value : [value]
      found = Nokogiri::HTML5.fragment(html).css(selector)
      ensure!(found.size == 1) { "expected one #{selector}, got #{found.size}" }
      expected = runs.map { |run| BauplanUIProperties.run_text(run) }.join
      ensure!(found.first.text == expected) { "text is #{found.first.text.inspect}, not #{expected.inspect}" }
      tags = runs.grep(Hash).map { |run| run.key?("strong") ? "strong" : run.key?("em") ? "em" : "a" }
      ensure!(found.first.element_children.map(&:name) == tags) { "elements are #{found.first.element_children.map(&:name)}, not #{tags}" }
      found.first.css("*").each do |element|
        allowed = element.name == "a" ? %w[class href] : []
        ensure!((element.attribute_nodes.map(&:name) - allowed).empty?) { "#{element.name} carries #{element.attribute_nodes.map(&:name)}" }
      end
      links = runs.grep(Hash).filter_map { |run| run["href"] }
      ensure!(found.first.css("a").map { |a| a["href"] } == links, "link destinations changed")
      ensure!(BauplanUI.inline_link?(value) == !links.empty?, "inline_link? disagrees with the markup")
      ensure!(BauplanUI.inline_link?(Schema.symbolize(Schema.copy(value))) == !links.empty?, "inline_link? misses symbol keys")
    }

  property :inline_template, "BauplanUI.inline puts each named part where the translated template names it",
    generate: lambda { |draw|
      names = %w[sheet author count].first(draw.int(1, 3))
      parts = names.to_h do |name|
        word = draw.pick(["A-101", "Ada", "%{sheet}", "100%", "<b>", " "])
        visible = word == " " ? "B2" : word
        [name, draw.pick([word, {"strong" => visible}, {"em" => visible}, {"label" => visible, "href" => "/sheets/1"}])]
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
      missing = failure_of(template) { |copy| BauplanUI.inline(copy, **arguments.call.except(name.to_sym)) }
      ensure!(missing&.path == "$.template", "a missing part was not reported on the template")
      extra = failure_of(template) { |copy| BauplanUI.inline(copy, **arguments.call, unused: "x") }
      ensure!(extra&.path == "$.unused", "an unused part was accepted")
    }
end
