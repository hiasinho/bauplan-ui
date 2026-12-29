# frozen_string_literal: true
require "minitest/autorun"
require "digest"
require "fileutils"
require "json"
require "open3"
require "tmpdir"
require_relative "../lib/bauplan_ui"

# A separate Rails process per environment: this suite never boots an app itself.
class PropshaftTest < Minitest::Test
  FILES = %w[bauplan-ui/bauplan-ui.css bauplan-ui/bauplan-ui.js bauplan-ui/theme.js].freeze
  # The application owns a theme.js too; neither may replace the other.
  OWN = {"application.css" => ":root { --app: 1; }\n", "theme.js" => "/* application theme */\n"}.freeze
  APP = {
    "Rakefile" => %(require_relative "config/application"\nRails.application.load_tasks\n),
    "bin/rails" => %(APP_PATH = File.expand_path("../config/application", __dir__)\nrequire "rails/commands"\n),
    "config/application.rb" => <<~RUBY,
      require "rails"
      require "action_controller/railtie"
      require "propshaft"
      require #{File.join(BauplanUI::ROOT, "lib/bauplan_ui").dump}
      class AssetFixture < Rails::Application
        config.root = File.expand_path("..", __dir__)
        config.load_defaults 8.1
        config.eager_load = Rails.env.production?
        config.secret_key_base = "synthetic" * 8
        config.logger = Logger.new($stderr, level: :warn)
      end
    RUBY
    "config/environment.rb" => %(require_relative "application"\nRails.application.initialize!\n),
    "config/initializers/assets.rb" => "Rails.application.config.assets.paths << BauplanUI.asset_path\n",
    "config/routes.rb" => %(Rails.application.routes.draw { root "pages#show" }\n),
    "app/controllers/pages_controller.rb" => "class PagesController < ActionController::Base\n  def show = render\nend\n",
    "app/assets/stylesheets/application.css" => OWN["application.css"],
    "app/assets/javascripts/theme.js" => OWN["theme.js"],
    "app/views/pages/show.html.erb" => <<~ERB,
      <%= stylesheet_link_tag "bauplan-ui/bauplan-ui" %>
      <%= stylesheet_link_tag :app %>
      <%= javascript_include_tag "bauplan-ui/bauplan-ui", "bauplan-ui/theme", "theme", defer: true %>
    ERB
    "probe.rb" => <<~'RUBY'
      require_relative "config/environment"
      require "digest"
      require "rack/mock"
      browser = Rack::MockRequest.new(Rails.application)
      get = ->(path) { browser.get(path, "HTTP_HOST" => "localhost", "REMOTE_ADDR" => "127.0.0.1") }
      served = get.("/").body.scan(/(?:href|src)="([^"]+)"/).flatten.map do |url|
        response = get.(url)
        {url:, status: response.status, type: response.content_type, digest: Digest::SHA256.hexdigest(response.body)}
      end
      private_files = %w[/assets/bauplan_ui.rb /assets/bauplan-ui/theme.json /assets/bauplan-ui/patterns.css /assets/../../lib/bauplan_ui.rb]
      puts JSON.generate(served:, private: private_files.map { |path| get.(path).status },
        resolver: Rails.application.assets.resolver.class.name,
        packaged: Rails.application.assets.load_path.assets.map { |asset| asset.path.to_s }.grep(/\A#{Regexp.escape(BauplanUI.asset_path + File::SEPARATOR)}/))
    RUBY
  }.freeze

  def test_the_package_holds_exactly_the_public_assets
    assert_equal File.expand_path(BauplanUI.asset_path), BauplanUI.asset_path
    assert_equal ["bauplan-ui"], Dir.children(BauplanUI.asset_path)
    assert_equal FILES, Dir.children(File.join(BauplanUI.asset_path, "bauplan-ui")).sort.map { |file| "bauplan-ui/#{file}" }
    FILES.each { |file| assert_equal expected(file), File.binread(File.join(BauplanUI.asset_path, file)), file }
  end

  def test_development_serves_the_package_without_precompiling
    in_app do
      assert_served(probe("development"), "Propshaft::Resolver::Dynamic")
      refute Dir.exist?("public")
    end
  end

  def test_production_precompiles_digested_files
    in_app do
      run_ruby("production", "bin/rails", "assets:precompile")
      manifest = JSON.parse(File.read("public/assets/.manifest.json"))
      # Action View contributes its own rails-ujs files.
      assert_equal [*FILES, *OWN.keys].sort, manifest.keys.grep_v(/\Arails-ujs/).sort
      paths = manifest.except(*manifest.keys.grep(/\Arails-ujs/)).values.map { |entry| entry.fetch("digested_path") }
      result = probe("production")
      assert_served(result, "Propshaft::Resolver::Static")
      assert_equal paths.map { |path| "/assets/#{path}" }.sort, result["served"].map { |asset| asset["url"] }.sort
    end
  end

  private

  def expected(file)
    return OWN[file] if OWN.key?(file)
    file.end_with?("theme.js") ? File.binread(File.join(BauplanUI::ROOT, "assets/theme.js")) : BauplanUI.asset(File.extname(file).delete(".")).b
  end

  def assert_served(result, resolver)
    assert_equal resolver, result["resolver"]
    assert_equal FILES.map { |file| File.join(BauplanUI.asset_path, file) }, result["packaged"].sort
    assert_equal [404], result["private"].uniq
    served = result["served"].to_h { |asset| [asset["url"][%r{\A/assets/(.+)-\h{8}\.}, 1] + File.extname(asset["url"]), asset] }
    # The library comes first, so the application can override its theme.
    assert_equal ["bauplan-ui/bauplan-ui.css", "application.css", "bauplan-ui/bauplan-ui.js", "bauplan-ui/theme.js", "theme.js"], served.keys
    [*FILES, *OWN.keys].each do |file|
      asset = served.fetch(file)
      assert_equal [200, Digest::SHA256.hexdigest(expected(file))], asset.values_at("status", "digest"), file
      assert_match(file.end_with?("css") ? %r{\Atext/css} : %r{\Atext/javascript}, asset["type"])
    end
  end

  def in_app
    Dir.mktmpdir("bauplan-ui-propshaft-") do |root|
      APP.each do |path, content|
        FileUtils.mkdir_p(File.dirname(File.join(root, path)))
        File.write(File.join(root, path), content)
      end
      Dir.chdir(root) { yield }
    end
  end

  def probe(env) = JSON.parse(run_ruby(env, "probe.rb"))

  def run_ruby(env, *command)
    clean = {"RAILS_ENV" => env, "RACK_ENV" => nil, "DATABASE_URL" => nil, "SECRET_KEY_BASE" => nil, "RAILS_MASTER_KEY" => nil}
    output, errors, status = Open3.capture3(clean, RbConfig.ruby, *command)
    assert status.success?, errors
    output
  end
end
