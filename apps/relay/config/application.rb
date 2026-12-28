require_relative "boot"
require "rails"
require "active_model/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "action_view/railtie"
require "rails/test_unit/railtie"
Bundler.require(*Rails.groups)

module Relay
  class Application < Rails::Application
    raise "Relay is a local demo" unless Rails.env.development? || Rails.env.test?

    config.load_defaults 8.1
    config.time_zone = "Central Time (US & Canada)"
    config.session_store :cookie_store, key: "_relay_291_radio", same_site: :lax
    config.public_file_server.enabled = true
    config.hosts = ["127.0.0.1", "localhost"]
    config.action_controller.allow_forgery_protection = true
    config.action_controller.forgery_protection_origin_check = true
  end
end
