# frozen_string_literal: true

# Inline sentences may contain links. Their labels share the emphasis
# vocabulary but cannot themselves contain a link.
module BauplanUI
  INLINE_RUNS = {link: {label: :inline_label, href: :href}, strong: {strong: :text}, em: {em: :text}}.freeze
  INLINE_LABEL_RUNS = INLINE_RUNS.except(:link).freeze

  class << self
    def check_inline(value, path, links: true)
      return check(value, :text, path) unless value.is_a?(Array)
      fail_at(path, "expected nonempty list") if value.empty?
      runs = value.each_with_index.map do |run, i|
        run.is_a?(String) ? run : check_inline_record(run, "#{path}[#{i}]", links: links)
      end
      # Literal runs keep their spacing, but something has to be readable.
      fail_at(path, "expected text, not only whitespace") if runs.all? { |run| run.is_a?(String) && run.strip.empty? }
      runs
    end

    def inline_link?(value)
      value.is_a?(Array) && value.any? { |run| run.is_a?(Hash) && (run.key?(:href) || run.key?("href")) }
    end

    # Fill a translated sentence without fixing its word order:
    #   BauplanUI.inline(t(".review"), sheet: {label: "A-101", href: "/sheets/1"}, name: "Ada")
    # %{name} may repeat, %% is a literal percent and a lone % stays as written.
    # Substituted text is never scanned for placeholders.
    def inline(template, **parts)
      fail_at("$.template", "expected string, got #{diagnostic_value(template)}") unless template.is_a?(String)
      values = parts.to_h do |name, part|
        [name.to_s, part.is_a?(String) ? part : check_inline_record(part, "$.#{name}")]
      end
      runs, text, used = [], +"", {}
      # A plain copy: a translation may arrive as an html_safe String subclass.
      String.new(template).split(/(%%|%\{[^{}]*\})/).each do |token|
        if token == "%%"
          text << "%"
        elsif token.start_with?("%{") && token.end_with?("}")
          name = token[2...-1]
          part = values.fetch(name) { fail_at("$.template", "no substitution for #{token}") }
          used[name] = true
          if part.is_a?(String)
            text << part
          else
            runs << text unless text.empty?
            runs << part.dup
            text = +""
          end
        else
          text << token
        end
      end
      extra = values.keys.find { |name| !used[name] }
      fail_at("$.#{extra}", "no %{#{extra}} placeholder in the template") if extra
      runs << text unless text.empty?
      check_inline(runs, "$.template")
    end

    private def check_inline_record(run, path, links: true)
      shapes = links ? "a {strong}, {em} or {label, href} record" : "a {strong} or {em} record"
      fail_at(path, "expected #{run.is_a?(Array) ? 'a flat list: ' : ''}a string or #{shapes}, got #{diagnostic_value(run)}") unless run.is_a?(Hash)
      fail_at(path, "record keys must be names") unless run.keys.all? { |key| key.respond_to?(:to_sym) }
      keys = run.keys.map(&:to_sym)
      twice = keys.find { |key| keys.count(key) > 1 }
      fail_at("#{path}.#{twice}", "duplicate key") if twice
      records = links ? INLINE_RUNS : INLINE_LABEL_RUNS
      fields = records.values.find { |shape| keys.any? { |key| shape.key?(key) } }
      unless fields
        allowed = records.values.flat_map(&:keys)
        unknown("#{path}.#{keys.first}", keys.first, allowed) unless keys.empty?
        fail_at(path, "expected #{shapes}")
      end
      check(run, {record: fields}, path)
    end
  end

  class View
    # For a value already checked by check_inline; every run is escaped text.
    def inline_text(value, links: true)
      return plain(value) unless value.is_a?(Array)
      value.each do |run|
        if run.is_a?(String) then plain(run)
        elsif run.key?(:strong) then strong { plain(run[:strong]) }
        elsif run.key?(:em) then em { plain(run[:em]) }
        elsif links then a(class: "bpu-link bpu-inline-link", href: run[:href]) { inline_text(run[:label], links: false) }
        else inline_text(run[:label], links: false)
        end
      end
      nil
    end
  end
end
