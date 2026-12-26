# frozen_string_literal: true

module BauplanUI
  # Render trusted project registrations in isolation. For renderers requiring
  # application objects, pass explicit fixture trees here, not in the portable
  # registry. Only HTML (never the objects themselves) goes to the browser.
  def self.previews(examples: {}, rails_view: nil)
    names = registry.keys - catalog.keys
    fail_at("$", "no project components registered; load a trusted file with -r") if names.empty?
    samples = {}
    examples.each do |name, node|
      name = name.to_s
      unknown("$.examples", name, names) unless names.include?(name)
      fail_at("$.examples.#{name}", "duplicate example") if samples.key?(name)
      samples[name] = node
    end
    rendered = names.to_h do |name|
      # The ordinary example lookup validates by rendering standalone. Render only
      # once here, with the caller's Rails view when provided.
      tree = samples.fetch(name) do
        metadata(name, check: false).fetch("example") { fail_at("$.ui", "#{name} has no example; supply a fixture") }
      end
      unless tree.is_a?(Hash) && (tree.key?(:ui) ^ tree.key?("ui")) && (tree[:ui] || tree["ui"]).to_s == name
        fail_at("$.examples.#{name}", "expected an example of #{name}")
      end
      html = View.new(normalize(tree), scope: "preview-#{name}", rails_view: rails_view).call
      fail_at("$.examples.#{name}", "example rendered no content") if html.strip.empty?
      [name, {html: html}]
    rescue Invalid => e
      [name, {error: e.message}]
    rescue StandardError => e
      # Don't serialize exception messages that could inspect a model.
      [name, {error: "could not render #{name} (#{e.class}); check the fixture and renderer"}]
    end
    {version: VERSION, css: asset("css"), js: asset("js"),
     themes: {default: theme, cobalt: theme(accent: "#2455ca", surface: :cool, radius: 8, font: :system, shadow: :none)},
     examples: rendered}
  end
end
