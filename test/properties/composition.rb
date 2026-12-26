# frozen_string_literal: true

module BauplanUIProperties
  # Install only during this check: discovery and generator coverage must continue
  # to describe the shipped registry, not a test application's extra component.
  property :recipe_slots, 'a composed card preserves slot order and root attributes and rejects control children in action slots',
    generate: lambda { |draw|
      {"actions" => Array.new(draw.int(1, 4)) { draw.pick(['Play', '予約', '&amp;', '<Publish>', '🌙']) },
       "root" => draw.pick(%w[release title-hint bpu-root-1]), "gap" => draw.pick(%w[xs sm md lg])}
    },
    check: lambda { |input|
      name = 'verify_release'
      BauplanUI.compose(name, kind: :group, required_slots: {actions: [:action]}) do |p|
        {ui: :card, title: 'Release', children: [{ui: :text, text: 'Ready'}], footer: p[:actions]}
      end
      begin
        buttons = input.fetch('actions').map { |label| {ui: :button, label: label} }
        recipe = {ui: name, id: input.fetch('root'), data: {owner: 'team'}, actions: buttons}
        wrap = ->(child) { {ui: :stack, gap: input.fetch('gap'), children: [child]} }
        expected = wrap.call({ui: :card, title: 'Release', children: [{ui: :text, text: 'Ready'}], id: recipe[:id], data: recipe[:data], footer: buttons})
        tree = wrap.call(recipe)
        ensure!(BauplanUI.render(JSON.parse(tree.to_json)) == BauplanUI.render(expected), 'slot or root forwarding changed')
        recipe[:actions] = buttons + [{ui: :input, label: 'Wrong kind'}]
        issues = BauplanUI.diagnose(tree)
        ensure!(issues.any? { |i| i[:path].start_with?("$.children[0].actions[#{buttons.length}]") }, 'wrong-kind child was not located')
      ensure
        BauplanUI.registry.delete(name)
        BauplanUI.recipes.delete(name)
      end
    }

  property :theme_bounds, 'the theme compiler normalizes accents and enforces token ranges',
    generate: lambda { |draw|
      tokens = BauplanUI.theme_contract[:tokens]
      {"accent" => format('#%06X', draw.int(0, 0xffffff)), "radius" => draw.int(-1, 31),
       **%i[surface font density shadow].to_h { |key| [key.to_s, draw.pick(tokens.fetch(key).fetch(:values))] }}
    },
    check: lambda { |input|
      range = BauplanUI.theme_contract[:tokens].fetch(:radius)
      valid = input.fetch('radius').between?(range.fetch(:min), range.fetch(:max))
      begin
        css = BauplanUI.theme(input)
        ensure!(valid, 'out-of-bounds radius accepted')
        ensure!(css == BauplanUI.theme(input.merge('accent' => input['accent'].downcase)), 'color normalization differs')
      rescue BauplanUI::Invalid => e
        ensure!(!valid && e.path.end_with?('radius')) { "unexpected theme validation: #{e.message}" }
      end
    }
end
