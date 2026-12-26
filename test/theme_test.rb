# frozen_string_literal: true
require "minitest/autorun"
require "json"
require "open3"
require_relative "../lib/bauplan_ui"
require_relative "../lib/bauplan_ui/theme"

class ThemeTest < Minitest::Test
  EXTREME_ACCENTS = %w[
    #000000 #ffffff #ffff00 #00ff00 #0000ff #ff0000 #ff00ff #00ffff
    #777777 #808080 #161616 #1e1f1d #25211d #fffefa #1747ad #ff5526
  ].freeze

  def parse_color_blocks(css)
    blocks = css.scan(/--canvas:[^}]+/)
    assert_equal 2, blocks.length, "Expected light and dark token blocks in:\n#{css}"
    blocks.map do |block|
      block.scan(/--([a-z-]+):(#[0-9a-f]{6});/).to_h { |name, hex| [name.tr("-", "_").to_sym, hex] }
    end
  end

  def node_eval(script, stdin_data = nil)
    stdout, stderr, status = Open3.capture3("node", "-e", script, stdin_data: stdin_data)
    assert status.success?, "Node failed: #{stderr}"
    stdout
  end

  def test_theme_contract_matches_shared_schema_and_is_frozen
    schema = JSON.parse(File.read(File.join(BauplanUI::ROOT, "assets/theme.json")))
    contract = BauplanUI.theme_contract

    assert_equal BauplanUI::VERSION, contract[:version]
    assert_equal "bauplan_ui.tokens", contract[:layer]
    assert_equal %i[accent radius density surface font shadow], contract[:defaults].keys
    assert_equal schema.fetch("defaults"), JSON.parse(JSON.generate(contract[:defaults]))
    assert_equal schema.fetch("tokens"), JSON.parse(JSON.generate(contract[:tokens]))

    assert_equal({type: "hex", pattern: "^#[0-9a-fA-F]{6}$", default: "#ff5526"}, contract[:tokens][:accent])
    assert_equal({type: "integer", min: 0, max: 30, unit: "px", default: 16}, contract[:tokens][:radius])
    assert_equal %w[compact standard comfortable], contract[:tokens][:density][:values]
    assert_equal %w[neutral cool warm], contract[:tokens][:surface][:values]
    assert_equal %w[inter system mono], contract[:tokens][:font][:values]
    assert_equal %w[none soft raised], contract[:tokens][:shadow][:values]

    assert contract.frozen?
    assert contract[:defaults].frozen?
    assert contract[:tokens].frozen?
    assert contract[:tokens][:density][:values].frozen?
  end

  def test_theme_input_forms_and_determinism
    default_css = BauplanUI.theme
    assert_equal default_css, BauplanUI.theme({})
    assert_equal default_css, BauplanUI.theme(BauplanUI.theme_contract[:defaults])

    a = BauplanUI.theme(accent: "#036BD6", radius: 10, density: :compact, surface: :cool, font: :mono, shadow: :none)
    b = BauplanUI.theme({"shadow" => "none", "font" => "mono", "surface" => "cool", "density" => "compact", "radius" => 10, "accent" => "#036bd6"})
    c = BauplanUI.theme({accent: "#036bd6", radius: 10, density: "compact", surface: "cool", font: "mono", shadow: "none"})
    assert_equal a, b
    assert_equal a, c
    assert_includes a, '/* BauplanUI {"accent":"#036bd6","radius":10,"density":"compact","surface":"cool","font":"mono","shadow":"none"} */'
  end

  def test_css_layer_wrapping_local_density_and_shadow_none
    css = BauplanUI.theme(density: "compact", shadow: "none")
    assert_match(/\A\/\* BauplanUI \{.*\} \*\/\n@layer bauplan_ui\.tokens \{\n/, css)
    assert_match(/\n\}\n\z/, css)
    assert_includes css, "--unit:3px; --control:32px; --pad:16px;"
    assert_includes css, ".bpu[data-density=standard],.bpu [data-density=standard] { --unit:4px; --control:38px; --pad:22px; }"
    assert_includes css, "--panel-shadow:none; --lift:none;"
    dark_block = css[/\.bpu\[data-theme=dark\],\.bpu \[data-theme=dark\] \{[^}]+\}/]
    assert_includes dark_block, "--lift:none;"

    soft_css = BauplanUI.theme(shadow: "soft")
    refute_includes soft_css, "--lift:none;"
  end

  def test_validation_raises_bauplan_ui_invalid
    err = assert_raises(BauplanUI::Invalid) { BauplanUI.theme(densiti: "compact") }
    assert_equal "$.densiti", err.path
    assert_includes err.message, "density"

    [
      nil, "bad", [], 42,
      {1 => "x"},
      {accent: "#ff5526", "accent" => "#000000"},
      {unknown: "value"},
      {accent: "red"},
      {accent: "#fff"},
      {accent: "#ff552600"},
      {accent: "#ff5526\n"},
      {accent: "#ff5526; color: red"},
      {accent: 123},
      {accent: nil},
      {radius: -1},
      {radius: 31},
      {radius: 16.0},
      {radius: "16"},
      {radius: true},
      {radius: nil},
      {density: "huge"},
      {density: 123},
      {density: nil},
      {density: ["compact"]},
      {surface: "obsidian"},
      {font: "comic"},
      {shadow: "massive"}
    ].each do |bad|
      assert_raises(BauplanUI::Invalid, "Expected BauplanUI::Invalid for #{bad.inspect}") { BauplanUI.theme(bad) }
    end

    assert_raises(BauplanUI::Invalid) { BauplanUI.theme({accent: "#ff5526"}, radius: 10) }
  end

  def test_surface_steps_follow_the_scheme_and_temperature
    %w[neutral cool warm].each do |surface|
      parse_color_blocks(BauplanUI.theme(surface: surface)).each_with_index do |tokens, idx|
        steps = tokens.values_at(:paper, :subtle, :hover, :line, :edge)
        luminances = steps.map { |color| BauplanUI::Theme.lum(color) }
        luminances.each_cons(2) { |a, b| assert_operator a, (idx.zero? ? :> : :<), b }
        assert_operator BauplanUI::Theme.contrast(tokens[:subtle], tokens[:hover]), :>=, 1.05
        if surface == "neutral"
          expected = idx.zero? ? %w[#ebebe8 #d5d6d1] : %w[#31322f #50514b]
          assert_equal expected, tokens.values_at(:hover, :edge)
        else
          direction = surface == "warm" ? :> : :<
          tokens.values_at(:hover, :edge).each do |color|
            red, green, blue = BauplanUI::Theme.rgb(color)
            assert_operator red, direction, green
            assert_operator green, direction, blue
          end
        end
      end
    end
  end

  def test_extreme_theme_contrast_guarantees
    EXTREME_ACCENTS.each do |accent|
      %w[neutral cool warm].each do |surface|
        css = BauplanUI.theme(accent: accent, surface: surface)
        parse_color_blocks(css).each_with_index do |tokens, idx|
          mode = idx == 0 ? "light" : "dark"
          assert_equal tokens[:accent], tokens[:focus]
          assert_operator BauplanUI::Theme.contrast(tokens[:focus], tokens[:hover]), :>=, 3.0,
            "focus/hover failed for #{accent} on #{surface} (#{mode})"
          assert_operator BauplanUI::Theme.contrast(tokens[:accent], tokens[:on_accent]), :>=, 4.5,
            "accent/on-accent failed for #{accent} on #{surface} (#{mode})"
          assert_operator BauplanUI::Theme.contrast(tokens[:accent], tokens[:paper]), :>=, 4.5,
            "accent/paper failed for #{accent} on #{surface} (#{mode})"
          assert_operator BauplanUI::Theme.contrast(tokens[:signal], tokens[:paper]), :>=, 3.0,
            "signal/paper failed for #{accent} on #{surface} (#{mode})"
        end
      end
    end
  end

  def test_ruby_and_js_compiler_source_parity
    cases = [{}]
    # All 81 combinations of density x surface x font x shadow with varied radii and accents
    radii = [0, 1, 16, 29, 30]
    accents = %w[#ff5526 #036BD6 #ffff00 #000000 #ffffff]
    idx = 0
    %w[compact standard comfortable].each do |density|
      %w[neutral cool warm].each do |surface|
        %w[inter system mono].each do |font|
          %w[none soft raised].each do |shadow|
            cases << {
              accent: accents[idx % accents.length],
              radius: radii[idx % radii.length],
              density: density,
              surface: surface,
              font: font,
              shadow: shadow
            }
            idx += 1
          end
        end
      end
    end

    # All extreme accents across all surfaces
    EXTREME_ACCENTS.each do |accent|
      %w[neutral cool warm].each do |surface|
        cases << {accent: accent, surface: surface}
      end
    end

    js_script = <<~JS
      const fs = require('node:fs');
      require(#{File.join(BauplanUI::ROOT, "assets/theme.js").to_json});
      const cases = JSON.parse(fs.readFileSync(0, 'utf8'));
      const outputs = cases.map(c => BauplanUITheme.compile(c));
      const contrasts = [
        ['#000000', '#ffffff'],
        ['#ff5526', '#1e1f1d'],
        ['#ffff00', '#fffefa'],
        ['#1747ad', '#191f2c']
      ].map(([a, b]) => BauplanUITheme.contrast(a, b));
      process.stdout.write(JSON.stringify({
        contract: BauplanUITheme.contract,
        defaults: BauplanUITheme.defaults,
        outputs,
        contrasts
      }));
    JS

    result = JSON.parse(node_eval(js_script, JSON.generate(cases)))

    # Schema and defaults parity
    assert_equal JSON.parse(JSON.generate(BauplanUI.theme_contract.except(:version))), result.fetch("contract")
    assert_equal JSON.parse(JSON.generate(BauplanUI.theme_contract[:defaults])), result.fetch("defaults")

    # Contrast math parity
    [
      %w[#000000 #ffffff],
      %w[#ff5526 #1e1f1d],
      %w[#ffff00 #fffefa],
      %w[#1747ad #191f2c]
    ].zip(result.fetch("contrasts")).each do |(a, b), js_ratio|
      assert_in_delta js_ratio, BauplanUI::Theme.contrast(a, b), 1e-12
    end

    # Byte-for-byte CSS parity across all cases
    cases.zip(result.fetch("outputs")).each do |input, js_css|
      rb_css = BauplanUI.theme(input)
      assert_equal js_css, rb_css, "Ruby/JS parity mismatch for #{input.inspect}"
    end
  end
end
