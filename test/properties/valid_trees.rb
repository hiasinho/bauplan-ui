# frozen_string_literal: true
require "cgi"

module BauplanUIProperties
  begin
    require "bauplan_ui/diagnostics"
  rescue LoadError
    nil # BauplanUI before 1.3 has no multi-error diagnostics; those checks are skipped.
  end

  # Attributes whose value is a list of ids that must exist in the same fragment.
  IDREFS = %w[for aria-describedby aria-labelledby aria-controls aria-owns aria-activedescendant
              aria-errormessage commandfor popovertarget list].freeze

  def self.rendered_ids(html) = html.scan(/\sid="([^"]*)"/).flatten

  def self.form_depth(html)
    depth = 0
    html.scan(%r{<(/?)form\b}).map { |close,| depth += close.empty? ? 1 : -1 }.max.to_i
  end

  # Check the source before HTML parsing can repair nested anchors. A label may
  # wrap its input, but must not capture an inline hint's link.
  def self.control_depth(html)
    depth = 0
    html.scan(%r{<(/?)(?:a|button|label)\b}).map { |close,| depth += close.empty? ? 1 : -1 }.max.to_i
  end

  # Ids are unique in a fragment and every reference BauplanUI wrote lands on one of them. A
  # reference the author wrote (label for:, button form:) may point outside the fragment.
  def self.check_ids(html, tree)
    ids = rendered_ids(html)
    ids += Schema.sites(tree).select { |site| site.type == :id && site.key != "id" }.map { |site| site.container[site.key] }
    repeated = rendered_ids(html).tally.select { |_, count| count > 1 }.keys
    ensure!(repeated.empty?) { "rendered ids repeat: #{repeated.join(", ")}" }
    IDREFS.each do |attribute|
      html.scan(/\s#{attribute}="([^"]*)"/).flatten.flat_map(&:split).each do |id|
        ensure!(ids.include?(id)) { "#{attribute}=#{id.inspect} points at no rendered id" }
      end
    end
    html.scan(/url\(#([^)]+)\)/).flatten.each { |id| ensure!(ids.include?(id)) { "url(##{id}) points at no rendered id" } }
    ids
  end

  # A candidate the generator could not validate cleanly must fail as BauplanUI::Invalid, at a path
  # that exists in the candidate. Anything else is a crash inside validation.
  def self.probe(entry)
    BauplanUI.validate(Schema.copy(entry["node"]), "$", allowed: entry["allowed"]&.map(&:to_sym))
  rescue BauplanUI::Invalid => e
    ensure!(Schema.resolves?(entry["node"], e.path)) { "error path #{e.path} (#{e.detail}) names nothing in #{JSON.generate(entry["node"])}" }
  rescue StandardError => e
    raise Failure, "validation crashed with #{e.class}: #{e.message} for #{JSON.generate(entry["node"])}"
  end

  property :valid_trees, "a valid tree renders deterministically, identically from JSON and Ruby, with unique resolvable ids and escaped text", reduce: "tree",
    generate: lambda { |draw|
      builder = TreeGen.new(draw)
      {"tree" => builder.node, "crashes" => builder.crashes}
    },
    check: lambda { |input|
      tree = input.fetch("tree")
      input.fetch("crashes", []).each { |entry| probe(entry) }
      TreeGen::NESTING.each { |name, limit| ensure!(Schema.nesting(tree, name) <= limit) { "generator bug: #{name} nests past #{limit}" } }
      html = begin
        BauplanUI.render(Schema.copy(tree))
      rescue BauplanUI::Invalid => e
        raise Failure, "generated tree was rejected at #{e.path}: #{e.detail}"
      end
      ensure!(BauplanUI.render(Schema.copy(tree)) == html, "two renders of one tree differ")

      # JSON parity: string keys and values against the symbols Ruby authors write.
      ruby = Schema.symbolic(tree)
      ensure!(BauplanUI.validate(ruby) == BauplanUI.validate(Schema.copy(tree)), "symbol and string trees normalize differently")
      ensure!(BauplanUI.render(ruby) == html, "symbol and string trees render differently")
      ensure!(BauplanUI.render(JSON.parse(JSON.generate(BauplanUI.validate(Schema.copy(tree))))) == html, "a normalized tree does not render like its source")

      ids = check_ids(html, tree)
      ensure!(form_depth(html) <= 1, "rendered markup nests one form in another")
      ensure!(control_depth(html) <= 1, "rendered markup nests links, buttons or labels")

      # The scope names generated ids and changes nothing else.
      other = BauplanUI.render(Schema.copy(tree), scope: "zzalt")
      ensure!(other.gsub("bpu-zzalt-", "bpu-root-") == html, "scope changes more than generated ids")
      ensure!((rendered_ids(other) & ids).none? { |id| id.start_with?("bpu-root-") }, "two scopes share a generated id")

      ensure!(!html.include?("<i data-pwn>") && !html.include?("\" data-pwn=\"1"), "authored text reached the markup unescaped")
      if BauplanUI.respond_to?(:diagnose)
        issues = BauplanUI.diagnose(Schema.copy(tree))
        ensure!(issues.empty?) { "render accepts the tree but diagnose reports #{issues.first(2).inspect}" }
      end
    }

  property :rejection_paths, "a typed tree that breaks a cross-field rule fails as BauplanUI::Invalid at a path inside it",
    generate: lambda { |draw|
      builder = TreeGen.new(draw)
      builder.node
      {"probes" => builder.rejections + builder.crashes}
    },
    check: lambda { |input|
      input.fetch("probes").each do |entry|
        probe(entry)
        next unless BauplanUI.respond_to?(:diagnose)
        issues = BauplanUI.diagnose(Schema.copy(entry["node"]))
        accepted = begin
          BauplanUI.validate(Schema.copy(entry["node"]), "$", allowed: entry["allowed"]&.map(&:to_sym))
          true
        rescue BauplanUI::Invalid
          false
        end
        # diagnose has no allowed: context, so only an unrestricted probe can be compared.
        ensure!(issues.empty? == accepted) { "validate #{accepted ? "accepts" : "rejects"} but diagnose reports #{issues.length} issue(s) for #{JSON.generate(entry["node"])}" } unless entry["allowed"]
        issues.each { |issue| ensure!(Schema.resolves?(entry["node"], issue[:path] || issue["path"])) { "diagnostic path #{issue[:path]} names nothing in #{JSON.generate(entry["node"])}" } }
      end
    }

  # Adversarial, and blind to how any component names its parts: render once, see which ids
  # BauplanUI derived from authored ones (title -> title-hint), then give exactly such an id to
  # another node. The author's ids are still unique, so the rendered ones must be too.
  property :derived_ids, "an authored id equal to an id BauplanUI derives elsewhere still renders unique ids", reduce: "tree",
    generate: lambda { |draw|
      tree = TreeGen.new(draw, budget: 8, ids: true).node
      authored = Schema.sites(tree).select { |site| site.type == :id && site.key == "id" }
      taken = authored.map { |site| site.container["id"] }
      derived = (rendered_ids(BauplanUI.render(Schema.copy(tree))) - taken).reject { |id| id.start_with?("bpu-") }.uniq.sort
      unless derived.empty?
        victim, id = draw.pick(authored), draw.pick(derived)
        previous = victim.container["id"]
        # References follow their target: a conditional's source and a menu item's dialog.
        sources = Schema.sites(tree).select do |site|
          (site.key == "dialog" || (site.key == "source" && site.container["ui"] == "conditional")) && site.container[site.key] == previous
        end
        renamed = [victim, *sources]
        renamed.each { |site| site.container[site.key] = id }
        begin
          BauplanUI.validate(Schema.copy(tree))
        rescue BauplanUI::Invalid
          renamed.each { |site| site.container[site.key] = previous }
        end
      end
      {"tree" => tree}
    },
    check: lambda { |input|
      tree = input.fetch("tree")
      authored = Schema.sites(tree).select { |site| site.type == :id && site.key == "id" }.map { |site| site.container["id"] }
      ensure!(authored.uniq == authored, "generator bug: authored ids repeat")
      check_ids(BauplanUI.render(Schema.copy(tree)), tree)
    }

  property :overlay_opening, "a modal takes a trigger, an explicit open state or both, and a menu item can open a dialog or alert_dialog",
    generate: lambda { |draw|
      {"ui" => draw.pick(%w[alert_dialog dialog drawer sheet]), "trigger" => draw.bool,
       "open" => draw.pick([nil, false, true]), "accept" => draw.int(0, 3), "menu" => draw.bool, "form" => draw.bool}
    },
    check: lambda { |input|
      require "nokogiri"
      ui, open = input.fetch("ui"), input["open"]
      node = {"ui" => ui, "id" => "archive", "title" => "Archive <this>?"}
      node["trigger"] = {"ui" => "button", "label" => "Archive drawing"} if input.fetch("trigger")
      node["open"] = open unless open.nil?
      if ui == "alert_dialog"
        node.merge!("description" => "It leaves the current set.", "confirm" => "Archive", "tone" => "danger")
        accept = [nil, {"action" => "drawings#archive"}, {"href" => "/drawings/42/archive", "method" => "post"},
                  {"href" => "/drawings"}][input.fetch("accept")]
        node["accept"] = accept if accept
      else
        node["children"] = [{"ui" => "text", "text" => "West elevation"}]
      end

      unless input.fetch("trigger") || !open.nil?
        error = failure_of(Schema.copy(node)) { |copy| BauplanUI.validate(copy) }
        ensure!(error&.path == "$.trigger") { "no trigger and no open: #{error&.message.inspect}" }
        ensure!(BauplanUI.diagnose(Schema.copy(node)).map { |issue| issue[:path] } == ["$.trigger"], "diagnose disagrees")
        next
      end

      tree = node
      if input.fetch("menu")
        menu = {"ui" => "dropdown_menu", "trigger" => {"ui" => "button", "label" => "Actions"},
                "items" => [{"label" => "Archive", "dialog" => "archive"}]}
        # A dialog node only takes a menu; alert_dialog is new as a target.
        if %w[alert_dialog dialog].include?(ui)
          tree = {"ui" => "stack", "children" => [menu, node]}
          issues = BauplanUI.lint(Schema.copy(tree), document: true)
          ensure!(issues.empty?) { "lint rejects a menu item that opens #{ui}: #{issues.first.inspect}" }
        end
      end
      tree = {"ui" => "form", "url" => "/drawings", "method" => "post", "children" => [tree]} if input.fetch("form") && ui == "alert_dialog"

      html = BauplanUI.render(Schema.copy(tree))
      check_ids(html, tree)
      root = Nokogiri::HTML5.fragment(html).at_css("#archive")
      panel = root.at_css("> dialog")
      ensure!(panel, "no dialog inside the authored id")
      ensure!(panel.key?("open") == (open == true), "open attribute does not follow the open prop")
      openers = root.css("> button")
      ensure!(openers.size == (input.fetch("trigger") ? 1 : 0), "trigger does not follow the trigger prop")
      openers.each do |button|
        ensure!(button["type"] == "button" && button["commandfor"] == panel["id"], "trigger is not an opener for its dialog")
        ensure!(button["aria-expanded"] == (open == true).to_s, "aria-expanded disagrees with open") unless ui == "dialog"
      end
      next unless ui == "alert_dialog"
      ensure!(panel["role"] == "alertdialog", "lost the alertdialog role")
      buttons = panel.css("button, a")
      ensure!(buttons.map { |b| b.text.strip } == ["Cancel", "Archive"], "Cancel must come first, so it gets focus")
      ensure!(buttons.first["command"] == "close" && buttons.first["commandfor"] == panel["id"], "Cancel does not close")
      ensure!(!html.include?("data-action=\"click-&gt;drawings#archive") || buttons.last.key?("data-bpu-confirm"), "accept bound elsewhere")
    }

  # Proves the pipeline end to end: `PROPERTY=selftest` must fail, shrink and write a fixture.
  property :selftest, "deliberately false: no tree contains a badge", selftest: true, reduce: "tree",
    generate: ->(draw) { {"tree" => TreeGen.new(draw).node} },
    check: ->(input) { ensure!(Schema.sites(input.fetch("tree")).none? { |site| site.kind == :node && site.spec.equal?(Schema::REGISTRY["badge"]) }, "found a badge") }
end
