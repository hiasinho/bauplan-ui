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

  # Proves the pipeline end to end: `PROPERTY=selftest` must fail, shrink and write a fixture.
  property :selftest, "deliberately false: no tree contains a badge", selftest: true, reduce: "tree",
    generate: ->(draw) { {"tree" => TreeGen.new(draw).node} },
    check: ->(input) { ensure!(Schema.sites(input.fetch("tree")).none? { |site| site.kind == :node && site.spec.equal?(Schema::REGISTRY["badge"]) }, "found a badge") }
end
