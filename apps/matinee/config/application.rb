require_relative "boot"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "action_view/railtie"
require "rails/test_unit/railtie"

Bundler.require(*Rails.groups)

module Matinee
  class Application < Rails::Application
    config.load_defaults 8.1
    raise "Local demo only" unless Rails.env.local?

    config.time_zone = "Eastern Time (US & Canada)"
    config.session_store :cookie_store, key: "_matinee_session", same_site: :lax
    config.eager_load = false
    config.active_record.dump_schema_after_migration = false
    config.active_record.maintain_test_schema = false
    config.filter_parameters += %i[email name authenticity_token]
    config.action_dispatch.show_exceptions = :rescuable
    config.action_controller.allow_forgery_protection = true
    config.hosts = ["127.0.0.1", "localhost"]
    config.hosts << "www.example.com" if Rails.env.test?
  end
end
