# frozen_string_literal: true

module BauplanUIProperties
  # The general invariants again, on trees that always start at a form or a conditional.
  roots = TreeGen::COMPOSED.select { |name| BauplanUI.registry.key?(name) }
  unless roots.empty?
    grow = ->(draw, **limits) { TreeGen.new(draw, **limits).then { |builder| [builder.rooted(draw.pick(roots)), builder] } }

    property :native_trees, "forms and conditionals hold every valid_trees invariant", reduce: "tree",
      generate: lambda { |draw|
        tree, builder = grow.call(draw)
        {"tree" => tree, "crashes" => builder.crashes}
      },
      check: ->(input) { PROPERTIES.fetch("valid_trees").check.call(input) }

    property :native_corruption, "one broken prop in or under a form or conditional is rejected at exactly that prop",
      generate: lambda { |draw|
        tree, = grow.call(draw, budget: 8)
        mutation, path = Corrupt.call(tree, draw)
        {"tree" => tree, "mutation" => mutation, "path" => path}
      },
      check: ->(input) { PROPERTIES.fetch("corruption_paths").check.call(input) }
  end

  # Another checkout (BAUPLAN_UI_LIB) may predate these nodes.
  if BauplanUI.registry.key?("form")
    property :form_nesting, "a form holding another form at any depth is rejected inside the outer one; sibling forms are not",
      generate: lambda { |draw|
        forms = Array.new(2) { |i| {"ui" => "form", "url" => draw.pick(TreeGen::LOCAL), "method" => draw.pick(TreeGen::VERBS), "id" => "form-#{i}",
                                 "children" => [{"ui" => "text", "text" => "Body #{i}"}]} }
        {"forms" => forms, "wrappers" => Array.new(draw.int(0, 3)) { draw.pick(%w[stack cluster split grid]) }}
      },
      check: lambda { |input|
        outer, inner = input.fetch("forms")
        wrap = ->(node) { input.fetch("wrappers").reduce(node) { |child, ui| {"ui" => ui, "children" => [child]} } }
        siblings = BauplanUI.render("ui" => "stack", "children" => [outer, wrap.call(inner)])
        ensure!(form_depth(siblings) == 1, "sibling forms did not render side by side")

        tree = outer.merge("children" => [wrap.call(inner)])
        error = failure_of(Schema.copy(tree)) { |copy| BauplanUI.render(copy) }
        ensure!(error, "rendered a form inside a form")
        ensure!(error.path.start_with?("$.children[0]")) { "nested form reported at #{error.path} (#{error.detail})" }
        ensure!(!BauplanUI.diagnose(Schema.copy(tree)).empty?, "diagnose accepts a form inside a form")
      }
  end

  if BauplanUI.registry.key?("conditional")
    property :conditional_rules, "a conditional takes exactly the one of checked and equals its source can answer and renders a real fieldset",
      generate: lambda { |draw|
        match = draw.bool ? {"checked" => draw.bool} : {"equals" => draw.pick(%w[draft final])}
        source = match.key?("checked") ? {"ui" => draw.pick(%w[checkbox switch])} : {"ui" => "select", "options" => {"draft" => "Draft", "final" => "Final"}}
        {"source" => source.merge("label" => "Status", "name" => "status", "id" => "status"), "match" => match,
         "legend" => draw.bool ? draw.pick(TreeGen::TEXT) : nil}
      },
      check: lambda { |input|
        match = input.fetch("match")
        node = {"ui" => "conditional", "source" => "status", "children" => [{"ui" => "input", "label" => "Reason", "name" => "reason"}]}
        node["legend"] = input["legend"] if input["legend"]
        tree = ->(extra) { {"ui" => "stack", "children" => [input.fetch("source"), node.merge(extra)]} }

        html = BauplanUI.render(tree.call(match))
        ensure!(html.scan(/<fieldset\b/).length == 1, "no single fieldset")
        ensure!(!input["legend"] || html.include?("<legend"), "legend was dropped")

        other = match.key?("checked") ? {"equals" => "draft"} : {"checked" => true}
        {"neither" => {}, "both" => match.merge(other), "the wrong one for its source" => other}.each do |label, extra|
          error = failure_of(tree.call(extra)) { |copy| BauplanUI.render(copy) }
          ensure!(error && error.path.start_with?("$.children[1]")) { "#{label}, checked/equals: #{error ? error.message : "accepted"}" }
        end
      }
  end
end
