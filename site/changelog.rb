# frozen_string_literal: true
require 'date'

module Site
  # Prepend a dated entry for each tagged version. Omit empty categories.
  RELEASES = JSON.parse(File.read('site/changelog.json'), freeze: true)
  CHANGE_TYPES = %w[added changed fixed removed].freeze

  def release_search
    RELEASES.map do |release|
      tag = "v#{release.fetch('version')}"
      ["#{tag} · #{release.fetch('title')}", "changelog.html##{tag}", 'Release', release.fetch('changes').values.flatten.join(' ')]
    end
  end

  def release_entry(release)
    version, date, title, changes = release.values_at('version', 'date', 'title', 'changes')
    raise "Invalid release: #{version}" unless version.match?(/\A\d+\.\d+\.\d+\z/) && !title.strip.empty? &&
      !changes.empty? && (changes.keys - CHANGE_TYPES).empty?

    groups = changes.map do |kind, items|
      raise "Empty #{kind} in #{version}" if items.empty? || items.any? { |s| s.strip.empty? }
      lines = items.map { |s| "<li>#{h(s).gsub(/`([^`]+)`/, '<code>\1</code>')}</li>" }
      %(<div data-change="#{kind}"><h3>#{kind.capitalize}</h3><ul>#{lines.join}</ul></div>)
    end
    <<~HTML
    <section class="revision" id="v#{version}" aria-labelledby="title-#{version}">
      <header>
        <div><a href="#v#{version}">v#{version}</a>#{'<span>Latest</span>' if version == BauplanUI::VERSION}</div>
        <time datetime="#{h date}">#{Date.iso8601(date).strftime('%B %-d, %Y')}</time>
        <a class="text-link" href="#{REPO}/releases/tag/v#{version}" aria-label="GitHub release v#{version}">GitHub release #{icon('arrow-up-right')}</a>
      </header>
      <div><h2 id="title-#{version}">#{h title}</h2>#{groups.join}</div>
    </section>
    HTML
  end

  def changelog
    versions = RELEASES.map { |release| release.fetch('version') }
    raise 'Update site/changelog.json for the current version' unless versions.first == BauplanUI::VERSION
    raise 'List each release once, newest first' unless versions.uniq.sort_by { |v| Gem::Version.new(v) }.reverse == versions
    write('changelog.json', File.read('site/changelog.json'))
    page('changelog.html', 'Changelog', 'Changelog', description: 'What each BauplanUI release added, changed, fixed or removed. Find release dates and downloads.') do
      options = ['all', *CHANGE_TYPES].map { |key| {value: key, label: key == 'all' ? 'All changes' : key.capitalize} }
      <<~HTML
      <div class="wrap history">
        <div class="page-head"><h1>Changelog</h1></div>
        <div class="history-tools">
          <div id="change-filter" hidden>#{render(ui: 'native_select', label: 'Filter by change type', hidden_label: true, name: 'change', options: options)}</div>
          <span role="status">#{versions.size} releases</span>
          <a class="text-link" href="changelog.json">View JSON #{icon('code-xml')}</a>
        </div>
        #{RELEASES.map { |release| release_entry(release) }.join}
      </div>
      HTML
    end
  end
end
