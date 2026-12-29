# frozen_string_literal: true

# One disposable Rails app per scenario. No host configuration or shared records.
ENV["RAILS_ENV"] = "test"
require "tmpdir"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "turbo-rails"
require "puma"
require_relative "../../lib/bauplan_ui"

scenario = ARGV.shift
abort "Choose membership, inventory, inspections, drawings, review, actions, briefs, issues, commissions or workbench" unless %w[membership inventory inspections drawings review actions briefs issues commissions workbench].include?(scenario)
root = Dir.mktmpdir("bauplan-ui-#{scenario}-")
at_exit { FileUtils.remove_entry(root) }
ENV["DATABASE_URL"] = "sqlite3:#{root}/test.sqlite3"

class ReadinessFixture < Rails::Application
  config.load_defaults 8.1
  config.eager_load = false
  config.enable_reloading = false
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new($stderr)
  config.log_level = :error
  config.action_controller.allow_forgery_protection = true
end

ReadinessFixture.config.root = root
public_dir = File.join(root, "public")
FileUtils.mkdir_p(public_dir)
ReadinessFixture.initialize!
ActiveRecord::Migration.verbose = false

class ReadinessController < ActionController::Base
  helper BauplanUI::Helper
  prepend_view_path __dir__
  layout -> { turbo_frame_request? ? "turbo_rails/frame" : "application" }
end

require_relative "ui"
require_relative scenario
if scenario == "review"
  require_relative "review_helper"
  ReviewsController.helper ReviewHelper
end

turbo = File.join(Gem.loaded_specs.fetch("turbo-rails").full_gem_path, "app/assets/javascripts")
%w[turbo.min.js turbo.min.js.map].each { |file| FileUtils.cp(File.join(turbo, file), public_dir) }
styles = [BauplanUI.asset("css")]
styles << BauplanUI.theme(APP_THEME) if defined?(APP_THEME)
styles << File.read(File.join(__dir__, "ui.css"))
scripts = [BauplanUI.asset("js")]
app_script = File.join(__dir__, "#{scenario}.js")
scripts << File.read(app_script) if File.file?(app_script)
File.write(File.join(public_dir, "app.css"), styles.join("\n"))
File.write(File.join(public_dir, "app.js"), scripts.join("\n;\n"))

server = Puma::Server.new(Rails.application)
server.add_tcp_listener("127.0.0.1", 0)
server.run
puts "http://127.0.0.1:#{server.connected_ports.first}"
$stdout.flush
$stdin.gets
server.stop(true)
