class EstimatesController < ApplicationController
  LIMIT = 50

  def index
    @filters = {q: params[:q].to_s.first(100), status: params[:status].to_s, client: params[:client].to_s}
    scope = Estimate.includes(:client, :clerk).order(number: :desc)
    scope = scope.search(@filters[:q]) if @filters[:q].present?
    scope = scope.where(status: @filters[:status]) if Estimate::STATUSES.key?(@filters[:status])
    scope = scope.where(client_id: @filters[:client]) if @filters[:client].present?
    @count = scope.count
    @estimates = scope.limit(LIMIT).to_a
    @clients = Client.order(:name)
    @unfinished = current_user.worksheets.in_progress.includes(:estimate).order(updated_at: :desc)
                              .reject { _1.payload == Worksheet::STARTER }
  end

  def show
    @estimate = Estimate.find(params.expect(:id))
  end
end
