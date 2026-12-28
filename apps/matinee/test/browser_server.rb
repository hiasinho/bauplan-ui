# Only accept a private test configuration, never a development database.
ENV["RAILS_ENV"] = "test"
ENV.fetch("MATINEE_BROWSER_RUN")
require_relative "../config/environment"
require "puma"
require "active_support/testing/time_helpers"

include ActiveSupport::Testing::TimeHelpers
travel_to Time.zone.local(2030, 3, 10, 9)
ActiveRecord::Migration.verbose = false
ActiveRecord::Base.connection_pool.migration_context.migrate
Rails.application.load_seed

server = Puma::Server.new(Rails.application)
server.add_tcp_listener("127.0.0.1", 0)
server.run
puts "READY http://127.0.0.1:#{server.connected_ports.first}"
STDOUT.flush
begin
  STDIN.read
ensure
  server.stop(true)
  ActiveRecord::Base.connection_pool.disconnect!
end
